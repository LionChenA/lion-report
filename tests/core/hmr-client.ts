export interface ViteHmrClient {
  clearQueue(): void;
  waitForMessage(
    label: string,
    predicate: (msg: Record<string, unknown>) => boolean,
  ): Promise<Record<string, unknown>>;
  sendCustom(event: string, data: Record<string, unknown>): void;
  close(): void;
}

export async function connectViteHmr(port: number): Promise<ViteHmrClient> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/`, "vite-hmr");
  const queue: Record<string, unknown>[] = [];
  const listeners = new Set<(msg: Record<string, unknown>) => void>();

  ws.addEventListener("message", (evt) => {
    const parsed = JSON.parse(typeof evt.data === "string" ? evt.data : String(evt.data)) as Record<
      string,
      unknown
    >;
    queue.push(parsed);
    for (const listener of listeners) listener(parsed);
  });

  await new Promise<void>((resolveOpen, rejectOpen) => {
    const timer = setTimeout(() => rejectOpen(new Error("Vite HMR WS open timeout")), 10_000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      resolveOpen();
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      rejectOpen(new Error("Vite HMR WS connection error"));
    });
  });

  const timeoutError = (label: string): Error =>
    new Error(
      `Timed out waiting for Vite HMR message [${label}]; queue=${JSON.stringify(
        queue.map((q) => ({
          type: q["type"],
          event: q["event"],
          diag: (q["data"] as { diagnostics?: readonly { code?: string }[] } | undefined)
            ?.diagnostics,
        })),
      )}`,
    );

  return {
    clearQueue() {
      queue.length = 0;
    },
    waitForMessage(label, predicate) {
      const existingIdx = queue.findIndex(predicate);
      if (existingIdx >= 0) {
        const [hit] = queue.splice(existingIdx, 1);
        if (hit !== undefined) return Promise.resolve(hit);
      }
      return new Promise<Record<string, unknown>>((resolveMsg, rejectMsg) => {
        const onMsg = (msg: Record<string, unknown>): void => {
          if (!predicate(msg)) return;
          clearTimeout(timer);
          listeners.delete(onMsg);
          const idx = queue.indexOf(msg);
          if (idx >= 0) queue.splice(idx, 1);
          resolveMsg(msg);
        };
        const timer = setTimeout(() => {
          listeners.delete(onMsg);
          rejectMsg(timeoutError(label));
        }, 15_000);
        listeners.add(onMsg);
      });
    },
    sendCustom(event, data) {
      ws.send(JSON.stringify({ type: "custom", event, data }));
    },
    close() {
      ws.close();
    },
  };
}
