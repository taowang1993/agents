import Foundation
import CoreImage
import ImageIO
import UniformTypeIdentifiers
import Vision

precondition(CommandLine.arguments.count == 3, "Usage: swift shadowrocket-qr.swift INPUT.txt OUTPUT.png")
let input = CommandLine.arguments[1]
let output = CommandLine.arguments[2]
precondition(!FileManager.default.fileExists(atPath: output), "Choose an unused output path")
let payload = try String(contentsOfFile: input, encoding: .utf8)
    .trimmingCharacters(in: .newlines)
precondition(!payload.isEmpty, "QR payload is empty")
let filter = CIFilter(name: "CIQRCodeGenerator", parameters: [
    "inputMessage": Data(payload.utf8),
    "inputCorrectionLevel": "M"
])!
guard let matrix = filter.outputImage else {
    preconditionFailure("Cannot encode the payload; use a short subscription URL")
}
let qr = matrix.samplingNearest()
    .transformed(by: CGAffineTransform(scaleX: 12, y: 12))
let bounds = qr.extent.insetBy(dx: -48, dy: -48)
let white = CIImage(color: CIColor.white).cropped(to: bounds)
let image = CIContext().createCGImage(qr.composited(over: white), from: bounds)!
let destination = CGImageDestinationCreateWithURL(
    URL(fileURLWithPath: output) as CFURL, UTType.png.identifier as CFString, 1, nil
)!
CGImageDestinationAddImage(destination, image, nil)
precondition(CGImageDestinationFinalize(destination), "PNG write failed")
try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: output)

// Verify the saved PNG, not merely the in-memory QR matrix.
let request = VNDetectBarcodesRequest()
request.symbologies = [.qr]
try VNImageRequestHandler(url: URL(fileURLWithPath: output)).perform([request])
precondition(request.results?.first?.payloadStringValue == payload, "QR round-trip failed")
print("Verified the saved QR image decodes to the supplied payload.")
