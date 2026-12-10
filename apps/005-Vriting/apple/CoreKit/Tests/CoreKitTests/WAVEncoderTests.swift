import Foundation
import Testing
@testable import CoreKit

@Suite("Slice 4 — WAVEncoder")
struct WAVEncoderTests {
    @Test("encodes PCM float samples into a valid 16-bit mono RIFF/WAVE payload")
    func encodesValidWAVHeaderAndSamples() {
        let samples: [Float] = [0.0, 0.5, -0.5, 1.0, -1.0]
        let wav = WAVEncoder.encodePCM16Mono(samples: samples, sampleRate: 16_000)

        // Standard PCM WAV header is 44 bytes + 2 bytes per sample
        #expect(wav.count == 44 + samples.count * 2)
        #expect(String(data: wav.subdata(in: 0..<4), encoding: .ascii) == "RIFF")
        #expect(String(data: wav.subdata(in: 8..<12), encoding: .ascii) == "WAVE")
        #expect(String(data: wav.subdata(in: 12..<16), encoding: .ascii) == "fmt ")
        #expect(String(data: wav.subdata(in: 36..<40), encoding: .ascii) == "data")
    }
}
