import 'package:flutter/services.dart';

import 'field_schema.dart';
import 'recognition/date_normalizer.dart';

/// Shared value normalizers for Taiwan invoice fields so data from OCR, QR,
/// AI, and manual keyboard input follow consistent formats.
class InvoiceFieldNormalizer {
  const InvoiceFieldNormalizer._();

  static final RegExp _invoiceNoParts = RegExp(
    r'^\s*([A-Za-z]{2})[-\s]*(\d{8})\s*$',
  );

  /// Normalizes a Taiwan invoice number to `XX-12345678` (uppercase 2-letter
  /// track + hyphen + 8 digits). If [raw] does not match a full 10-char
  /// invoice number, returns trimmed uppercase text without corrupting partial
  /// user input.
  static String normalizeInvoiceNo(String raw) {
    final half = DateNormalizer.toHalfWidth(raw).trim();
    if (half.isEmpty) return '';
    final match = _invoiceNoParts.firstMatch(half);
    if (match != null) {
      return '${match.group(1)!.toUpperCase()}-${match.group(2)!}';
    }
    return half.toUpperCase();
  }

  /// Strips all non-digit characters (converting full-width digits first) and
  /// caps length to 8 digits for Taiwan Business Administration Numbers (統編).
  static String normalizeTaxId(String raw) {
    final half = DateNormalizer.toHalfWidth(raw);
    final digits = half.replaceAll(RegExp(r'[^0-9]'), '');
    return digits.length <= 8 ? digits : digits.substring(0, 8);
  }

  /// Normalizes monetary amounts by stripping thousands commas (`,`, `，`),
  /// currency prefixes/suffixes, and trailing `.00` decimals, returning pure
  /// integer digits (or empty string if no digits exist).
  static String normalizeAmount(String raw) {
    final half = DateNormalizer.toHalfWidth(raw).trim();
    if (half.isEmpty) return '';
    // Drop trailing decimal `.00` / `.0` before stripping non-digits so
    // `1,280.00` becomes `1280` rather than `128000`.
    final withoutZeroDecimals = half.replaceFirst(RegExp(r'\.0+\b'), '');
    final digits = withoutZeroDecimals.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.isEmpty) return '';
    // Avoid leading zeros like `00120` while keeping single `0`.
    final parsed = int.tryParse(digits);
    return parsed?.toString() ?? digits;
  }
}

/// Enforces Taiwan uniform invoice number format (`XX-12345678`):
/// - Automatically uppercases the 2-letter track.
/// - Automatically inserts `-` between the 2 letters and 8 digits.
/// - Rejects invalid characters and caps at 11 characters (`XX-12345678`).
class InvoiceNoInputFormatter extends TextInputFormatter {
  const InvoiceNoInputFormatter();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final half = DateNormalizer.toHalfWidth(newValue.text).toUpperCase();
    // Extract up to 2 leading letters and up to 8 following digits.
    final letters = StringBuffer();
    final digits = StringBuffer();
    var hasExplicitHyphen = false;

    for (final code in half.codeUnits) {
      if (letters.length < 2 && code >= 65 && code <= 90) {
        letters.writeCharCode(code);
      } else if (letters.length == 2 && code == 45 /* '-' */ && digits.isEmpty) {
        hasExplicitHyphen = true;
      } else if (letters.length == 2 &&
          digits.length < 8 &&
          code >= 48 &&
          code <= 57) {
        digits.writeCharCode(code);
      }
    }

    final lStr = letters.toString();
    final dStr = digits.toString();
    final formatted = dStr.isNotEmpty
        ? '$lStr-$dStr'
        : (hasExplicitHyphen && lStr.length == 2 ? '$lStr-' : lStr);

    // Keep cursor near the end or adjusted proportionally when auto-inserting `-`.
    var offset = newValue.selection.extentOffset;
    if (offset < 0 || offset > formatted.length) {
      offset = formatted.length;
    } else if (formatted.length > newValue.text.length &&
        offset >= 2 &&
        formatted.contains('-')) {
      offset = (offset + 1).clamp(0, formatted.length);
    }

    return TextEditingValue(
      text: formatted,
      selection: TextSelection.collapsed(offset: offset),
    );
  }
}

/// Enforces 8-digit numeric-only input for Taiwan tax IDs (統一編號).
class TaxIdInputFormatter extends TextInputFormatter {
  const TaxIdInputFormatter();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final cleaned = InvoiceFieldNormalizer.normalizeTaxId(newValue.text);
    final offset = newValue.selection.extentOffset.clamp(0, cleaned.length);
    return TextEditingValue(
      text: cleaned,
      selection: TextSelection.collapsed(offset: offset),
    );
  }
}

/// Enforces integer-only numeric input for monetary fields (total, pre-tax,
/// tax), stripping commas, currency symbols, and non-digit characters.
class AmountInputFormatter extends TextInputFormatter {
  const AmountInputFormatter();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final half = DateNormalizer.toHalfWidth(newValue.text);
    final withoutZeroDecimals = half.replaceFirst(RegExp(r'\.0+$'), '');
    final cleaned = withoutZeroDecimals.replaceAll(RegExp(r'[^0-9]'), '');
    final offset = newValue.selection.extentOffset.clamp(0, cleaned.length);
    return TextEditingValue(
      text: cleaned,
      selection: TextSelection.collapsed(offset: offset),
    );
  }
}

/// Convenience factory mapping standard Invox field keys to their input
/// formatters.
class InvoiceFieldFormatters {
  const InvoiceFieldFormatters._();

  static List<TextInputFormatter> forFieldKey(String fieldKey) {
    return switch (fieldKey) {
      StandardFieldKeys.invoiceNo => const [InvoiceNoInputFormatter()],
      StandardFieldKeys.sellerTaxId ||
      StandardFieldKeys.buyerTaxId => const [TaxIdInputFormatter()],
      StandardFieldKeys.total ||
      StandardFieldKeys.subtotal ||
      StandardFieldKeys.tax => const [AmountInputFormatter()],
      _ => const [],
    };
  }
}
