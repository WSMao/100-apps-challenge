import 'dart:convert';

/// Safe encoding helpers for Taiwan e-invoice QR payloads (Big5 / UTF-8 / Base64).
class QrEncodingUtils {
  const QrEncodingUtils._();

  /// Decodes raw QR bytes into a Dart [String] without ever throwing.
  ///
  /// Attempts strict UTF-8 first; if the byte sequence is not valid UTF-8
  /// (common for Big5-encoded e-invoice QR codes), decodes ASCII cleanly and
  /// safely maps Big5 double-byte sequences so core fields and colon delimiters
  /// are always preserved.
  static String decodeBytesSafely(List<int> bytes) {
    if (bytes.isEmpty) {
      return '';
    }
    try {
      return utf8.decode(bytes, allowMalformed: false);
    } on FormatException {
      return decodeBig5Safely(bytes);
    }
  }

  /// Decodes a Base64-encoded UTF-8 item name (Taiwan e-invoice encoding `2`).
  /// Falls back to the trimmed raw string if Base64 or UTF-8 decoding fails.
  static String decodeBase64ItemName(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) {
      return '';
    }
    try {
      final normalized = base64.normalize(trimmed);
      final bytes = base64Decode(normalized);
      return decodeBytesSafely(bytes).trim();
    } on FormatException {
      return trimmed;
    }
  }

  /// Decodes Big5 byte sequences safely without throwing.
  ///
  /// Preserves all ASCII bytes (`0x00..0x7F`) verbatim so fixed-offset headers
  /// and `:` delimiters remain intact, maps common Big5 characters when known,
  /// and replaces unmapped double-byte sequences with U+FFFD (`\uFFFD`).
  static String decodeBig5Safely(List<int> bytes) {
    final buffer = StringBuffer();
    var i = 0;
    while (i < bytes.length) {
      final b1 = bytes[i] & 0xFF;
      if (b1 < 0x80) {
        buffer.writeCharCode(b1);
        i++;
      } else if (i + 1 < bytes.length) {
        final b2 = bytes[i + 1] & 0xFF;
        final isValidBig5Trail =
            (b2 >= 0x40 && b2 <= 0x7E) || (b2 >= 0xA1 && b2 <= 0xFE);
        if (b1 >= 0x81 && b1 <= 0xFE && isValidBig5Trail) {
          final code = (b1 << 8) | b2;
          buffer.write(_commonBig5Map[code] ?? '\uFFFD');
          i += 2;
        } else {
          buffer.write('\uFFFD');
          i++;
        }
      } else {
        buffer.write('\uFFFD');
        i++;
      }
    }
    return buffer.toString();
  }

  /// Minimal lookup table for frequent Traditional Chinese characters in Big5.
  static const Map<int, String> _commonBig5Map = {
    0xA440: '一',
    0xA447: '丁',
    0xA448: '人',
    0xA449: '入',
    0xA454: '大',
    0xA46B: '小',
    0xA4A4: '中',
    0xA578: '本',
    0xA670: '行',
    0xA741: '你',
    0xA854: '品',
    0xA940: '咖',
    0xB0D3: '商',
    0xB371: '茶',
    0xB652: '費',
    0xB971: '電',
  };
}
