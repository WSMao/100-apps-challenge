import Foundation

public enum WAVEncoder {
    /// Encodes normalized [-1.0, 1.0] mono Float32 PCM samples into a 16-bit PCM RIFF/WAVE payload.
    public static func encodePCM16Mono(samples: [Float], sampleRate: UInt32 = 16_000) -> Data {
        let numChannels: UInt16 = 1
        let bitsPerSample: UInt16 = 16
        let byteRate: UInt32 = sampleRate * UInt32(numChannels) * UInt32(bitsPerSample / 8)
        let blockAlign: UInt16 = numChannels * (bitsPerSample / 8)
        let dataSize: UInt32 = UInt32(samples.count) * UInt32(blockAlign)
        let chunkSize: UInt32 = 36 + dataSize

        var data = Data(capacity: 44 + Int(dataSize))
        data.append(contentsOf: "RIFF".utf8)
        appendLittleEndian(chunkSize, to: &data)
        data.append(contentsOf: "WAVE".utf8)

        data.append(contentsOf: "fmt ".utf8)
        appendLittleEndian(UInt32(16), to: &data) // PCM subchunk size
        appendLittleEndian(UInt16(1), to: &data)  // PCM format
        appendLittleEndian(numChannels, to: &data)
        appendLittleEndian(sampleRate, to: &data)
        appendLittleEndian(byteRate, to: &data)
        appendLittleEndian(blockAlign, to: &data)
        appendLittleEndian(bitsPerSample, to: &data)

        data.append(contentsOf: "data".utf8)
        appendLittleEndian(dataSize, to: &data)

        for sample in samples {
            let clamped = max(-1.0, min(1.0, sample))
            let scaled = Int16(clamped * Float(Int16.max))
            appendLittleEndian(scaled, to: &data)
        }

        return data
    }

    private static func appendLittleEndian<T: FixedWidthInteger>(_ value: T, to data: inout Data) {
        var le = value.littleEndian
        withUnsafeBytes(of: &le) { data.append(contentsOf: $0) }
    }
}
