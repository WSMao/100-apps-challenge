/// Normalizes Taiwan ROC (民國) and Gregorian dates into `YYYY-MM-DD`,
/// with confidence scoring so callers can rank multiple OCR candidates.
class DateNormalizer {
  const DateNormalizer._();

  static final RegExp _rocCompactPattern = RegExp(r'^(\d{3})(\d{2})(\d{2})$');

  /// Explicit `中華民國` or `民國` prefix followed by ROC year/month/day.
  /// Allows `年/月/日`, `/`, `-`, `.`, or whitespace separators (e.g.
  /// `中華民國 115 年 03 月 18 日`, `民國114/05/02`, `中華民國 115 03 18`).
  static final RegExp _explicitRocPattern = RegExp(
    r'(?:中\s*華\s*)?民\s*國\s*[:：]?\s*(\d{2,3})\s*(?:年|[\/\-\.\s])\s*(\d{1,2})\s*(?:月|[\/\-\.\s])\s*(\d{1,2})(?:\s*日)?(?!\d)',
  );

  /// Explicit Gregorian 2000s date (`2000..2099`).
  static final RegExp _gregorianPattern = RegExp(
    r'(?<!\d)(20\d{2})\s*[\/\-\.年]\s*(\d{1,2})\s*[\/\-\.月]\s*(\d{1,2})(?:\s*日)?(?!\d)',
  );

  /// Unprefixed ROC date strictly in `100..199` (民國 100 多年).
  static final RegExp _unprefixedRocPattern = RegExp(
    r'(?<!\d)(1\d{2})\s*[\/\-\.年]\s*(\d{1,2})\s*[\/\-\.月]\s*(\d{1,2})(?:\s*日)?(?!\d)',
  );

  /// Converts full-width ASCII digits/punctuation and common dashes to half-width.
  static String toHalfWidth(String input) {
    final buf = StringBuffer();
    for (final code in input.codeUnits) {
      if (code == 0x3000) {
        buf.writeCharCode(0x20);
      } else if (code >= 0xFF01 && code <= 0xFF5E) {
        buf.writeCharCode(code - 0xFEE0);
      } else if (code == 0x2013 || code == 0x2014 || code == 0x2212) {
        buf.writeCharCode(0x2D); // en-dash / em-dash / minus -> '-'
      } else {
        buf.writeCharCode(code);
      }
    }
    return buf.toString();
  }

  /// Converts a 7-digit ROC compact date (`YYYMMDD`, e.g. `1150318`) to
  /// Gregorian `YYYY-MM-DD`, returning `null` if invalid.
  static String? normalizeRocCompact(String raw) {
    final normalized = toHalfWidth(raw).trim();
    final match = _rocCompactPattern.firstMatch(normalized);
    if (match == null) {
      return null;
    }
    final rocYear = int.tryParse(match.group(1)!);
    final month = int.tryParse(match.group(2)!);
    final day = int.tryParse(match.group(3)!);
    if (rocYear == null || month == null || day == null || rocYear < 80 || rocYear > 199) {
      return null;
    }
    return _formatValidDate(rocYear + 1911, month, day);
  }

  /// Extracts the highest-confidence valid Gregorian or ROC date from [raw]
  /// along with its confidence score:
  /// - `100`: explicit `中華民國` / `民國` prefix (`80..199`)
  /// - `80`: explicit Gregorian 2000s (`2000..2099`)
  /// - `65`: unprefixed ROC (`100..199`)
  /// - `55`: compact 7-digit ROC (`100..199`)
  static ({String date, int score})? extractBest(String raw) {
    final trimmed = toHalfWidth(raw).trim();
    if (trimmed.isEmpty) {
      return null;
    }

    ({String date, int score})? best;

    void consider(String? formatted, int score) {
      if (formatted == null) return;
      if (best == null || score > best!.score) {
        best = (date: formatted, score: score);
      }
    }

    // 1. Explicit 中華民國 / 民國 prefix (highest priority)
    for (final match in _explicitRocPattern.allMatches(trimmed)) {
      final rocYear = int.tryParse(match.group(1)!);
      final month = int.tryParse(match.group(2)!);
      final day = int.tryParse(match.group(3)!);
      if (rocYear != null &&
          month != null &&
          day != null &&
          rocYear >= 80 &&
          rocYear <= 199) {
        consider(_formatValidDate(rocYear + 1911, month, day), 100);
      }
    }

    // 2. Explicit 4-digit Gregorian 2000s date (`2000..2099`)
    for (final match in _gregorianPattern.allMatches(trimmed)) {
      final year = int.tryParse(match.group(1)!);
      final month = int.tryParse(match.group(2)!);
      final day = int.tryParse(match.group(3)!);
      if (year != null &&
          month != null &&
          day != null &&
          year >= 2000 &&
          year <= 2099) {
        consider(_formatValidDate(year, month, day), 80);
      }
    }

    // 3. Unprefixed ROC date strictly in `100..199`
    for (final match in _unprefixedRocPattern.allMatches(trimmed)) {
      final rocYear = int.tryParse(match.group(1)!);
      final month = int.tryParse(match.group(2)!);
      final day = int.tryParse(match.group(3)!);
      if (rocYear != null &&
          month != null &&
          day != null &&
          rocYear >= 100 &&
          rocYear <= 199) {
        consider(_formatValidDate(rocYear + 1911, month, day), 65);
      }
    }

    // 4. Compact 7-digit ROC date if the entire token matches
    if (best == null) {
      consider(normalizeRocCompact(trimmed), 55);
    }

    return best;
  }

  /// Extracts and normalizes the best valid Gregorian or ROC date from [raw]
  /// into `YYYY-MM-DD`, returning `null` if no valid date is found.
  static String? normalize(String raw) => extractBest(raw)?.date;

  static String? _formatValidDate(int year, int month, int day) {
    if (year < 1991 || year > 2110 || month < 1 || month > 12 || day < 1) {
      return null;
    }
    final dt = DateTime.utc(year, month, day);
    if (dt.year != year || dt.month != month || dt.day != day) {
      return null;
    }
    final y = year.toString().padLeft(4, '0');
    final m = month.toString().padLeft(2, '0');
    final d = day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }
}
