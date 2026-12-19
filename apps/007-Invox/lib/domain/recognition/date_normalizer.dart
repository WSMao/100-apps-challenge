/// Normalizes Taiwan ROC (民國) and Gregorian dates into `YYYY-MM-DD`.
class DateNormalizer {
  const DateNormalizer._();

  static final RegExp _rocCompactPattern = RegExp(r'^(\d{3})(\d{2})(\d{2})$');

  static final RegExp _gregorianPattern = RegExp(
    r'(?<!\d)((?:19|20)\d{2})\s*[\/\-\.年]\s*(\d{1,2})\s*[\/\-\.月]\s*(\d{1,2})(?:\s*日)?(?!\d)',
  );

  static final RegExp _rocTextPattern = RegExp(
    r'(?:(?:中華)?民國\s*)?(?<!\d)(\d{2,3})\s*[\/\-\.年]\s*(\d{1,2})\s*[\/\-\.月]\s*(\d{1,2})(?:\s*日)?(?!\d)',
  );

  /// Converts a 7-digit ROC compact date (`YYYMMDD`, e.g. `1150318`) to
  /// Gregorian `YYYY-MM-DD`, returning `null` if invalid.
  static String? normalizeRocCompact(String raw) {
    final match = _rocCompactPattern.firstMatch(raw.trim());
    if (match == null) {
      return null;
    }
    final rocYear = int.tryParse(match.group(1)!);
    final month = int.tryParse(match.group(2)!);
    final day = int.tryParse(match.group(3)!);
    if (rocYear == null || month == null || day == null || rocYear <= 0) {
      return null;
    }
    return _formatValidDate(rocYear + 1911, month, day);
  }

  /// Extracts and normalizes the first valid Gregorian or ROC date from [raw]
  /// into `YYYY-MM-DD`, returning `null` if no valid date is found.
  static String? normalize(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) {
      return null;
    }

    // Check compact 7-digit ROC date if the entire token matches.
    final compact = normalizeRocCompact(trimmed);
    if (compact != null) {
      return compact;
    }

    // Prefer explicit 4-digit Gregorian dates first so `2026/03/18` isn't
    // partially matched as a 3-digit ROC year.
    for (final match in _gregorianPattern.allMatches(trimmed)) {
      final year = int.tryParse(match.group(1)!);
      final month = int.tryParse(match.group(2)!);
      final day = int.tryParse(match.group(3)!);
      if (year != null && month != null && day != null) {
        final formatted = _formatValidDate(year, month, day);
        if (formatted != null) {
          return formatted;
        }
      }
    }

    for (final match in _rocTextPattern.allMatches(trimmed)) {
      final rocYear = int.tryParse(match.group(1)!);
      final month = int.tryParse(match.group(2)!);
      final day = int.tryParse(match.group(3)!);
      if (rocYear != null &&
          month != null &&
          day != null &&
          rocYear >= 50 &&
          rocYear <= 250) {
        final formatted = _formatValidDate(rocYear + 1911, month, day);
        if (formatted != null) {
          return formatted;
        }
      }
    }

    return null;
  }

  static String? _formatValidDate(int year, int month, int day) {
    if (year < 1912 || year > 2200 || month < 1 || month > 12 || day < 1) {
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
