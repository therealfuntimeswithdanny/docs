// Turns numbered PNGs into an H.264 MP4 with macOS's own encoder, so making the
// site's videos needs nothing installed (scripts/videos/film.mjs runs this).
//
//   swift scripts/encode-video.swift <folder of 00000.png …> <frames a second> <bits a second> <out.mp4>

import AVFoundation
import CoreGraphics
import ImageIO

// The deprecation warnings on macOS 27 are about newer ways to do the same; these work on older ones too.

let args = CommandLine.arguments
guard args.count == 5, let rate = Int32(args[2]), let bits = Int(args[3]) else { fatalError("Usage: encode-video.swift <folder> <fps> <bits> <out.mp4>") }
let folder = URL(fileURLWithPath: args[1])
let out = URL(fileURLWithPath: args[4])
let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
  .filter { $0.pathExtension == "png" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
func image(_ url: URL) -> CGImage {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { fatalError("Couldn't read \(url.path)") }
  return image
}
guard let first = files.first.map(image) else { fatalError("No frames in \(folder.path)") }
let (width, height) = (first.width, first.height)

try? FileManager.default.removeItem(at: out)
let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
// What says how to play it comes first, so it starts before it's all there.
writer.shouldOptimizeForNetworkUse = true
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
  AVVideoColorPropertiesKey: [
    AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
    AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
    AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
  ],
  AVVideoCompressionPropertiesKey: [
    AVVideoAverageBitRateKey: bits, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
    AVVideoMaxKeyFrameIntervalKey: Int(rate) * 4, AVVideoExpectedSourceFrameRateKey: Int(rate),
  ],
])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
])
writer.add(input)
guard writer.startWriting() else { fatalError("\(writer.error!)") }
writer.startSession(atSourceTime: .zero)
let space = CGColorSpace(name: CGColorSpace.itur_709)!
for (index, file) in files.enumerated() {
  autoreleasepool {
    while !input.isReadyForMoreMediaData { usleep(1000) }
    var buffer: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &buffer)
    let pixels = buffer!
    CVPixelBufferLockBaseAddress(pixels, [])
    let context = CGContext(data: CVPixelBufferGetBaseAddress(pixels), width: width, height: height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(pixels),
      space: space, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    // The same numbers in and out: browsers read them back as sRGB.
    let frame = image(file)
    context.draw(frame.copy(colorSpace: space) ?? frame, in: CGRect(x: 0, y: 0, width: width, height: height))
    CVPixelBufferUnlockBaseAddress(pixels, [])
    if !adaptor.append(pixels, withPresentationTime: CMTime(value: CMTimeValue(index), timescale: rate)) { fatalError("\(writer.error!)") }
  }
}
input.markAsFinished()
writer.endSession(atSourceTime: CMTime(value: CMTimeValue(files.count), timescale: rate))
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
guard writer.status == .completed else { fatalError("\(writer.error!)") }
let size = (try FileManager.default.attributesOfItem(atPath: out.path)[.size] as! NSNumber).intValue
print("wrote \(out.path): \(files.count) frames, \(size / 1000) KB")
