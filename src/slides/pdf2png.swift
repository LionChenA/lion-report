import Foundation
import PDFKit
import AppKit

let args = CommandLine.arguments
guard args.count >= 3 else {
    FileHandle.standardError.write("usage: pdf2png.swift <pdf> <outdir> [width_px]\n".data(using: .utf8)!)
    exit(2)
}
let targetWidth = args.count >= 4 ? (Double(args[3]) ?? 2000.0) : 2000.0
guard let doc = PDFDocument(url: URL(fileURLWithPath: args[1])) else {
    FileHandle.standardError.write("cannot open pdf: \(args[1])\n".data(using: .utf8)!)
    exit(1)
}
try FileManager.default.createDirectory(atPath: args[2], withIntermediateDirectories: true)
for i in 0..<doc.pageCount {
    guard let page = doc.page(at: i) else { continue }
    let bounds = page.bounds(for: .mediaBox)
    let scale = CGFloat(targetWidth) / max(bounds.width, 1.0)
    let size = CGSize(width: bounds.width * scale, height: bounds.height * scale)
    let img = page.thumbnail(of: size, for: .mediaBox)
    guard let tiff = img.tiffRepresentation,
          let rep = NSBitmapImageRep(data: tiff),
          let png = rep.representation(using: .png, properties: [:]) else {
        exit(1)
    }
    let name = String(format: "%@/slide_%02d.png", args[2], i + 1)
    try png.write(to: URL(fileURLWithPath: name))
}
