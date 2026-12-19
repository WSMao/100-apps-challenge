import 'date_normalizer.dart';
import 'recognition_models.dart';

/// Rule-based OCR keyword and regex extractor for Taiwan invoices.
///
/// Extracts invoice number (`[A-Z]{2}-?\d{8}`), 8-digit tax IDs, seller name,
/// ROC/Gregorian date (`YYYY-MM-DD`), pre-tax/tax/total amounts, and invoice
/// type from noisy OCR text blocks while preserving each matched field's
/// normalized [NormalizedBoundingBox] for live camera AR overlays.
class OcrKeywordExtractor {
  const OcrKeywordExtractor();

  static final RegExp _invoiceNoPattern = RegExp(
    r'(?<![A-Za-z0-9])([A-Za-z]{2})[-\s]?(\d{8})(?!\d)',
  );

  static final RegExp _taxIdPattern = RegExp(r'(?<!\d)(\d{8})(?!\d)');

  static final RegExp _periodHeaderPattern = RegExp(r'\d{2,3}\s*年\s*\d{1,2}\s*[-~～]\s*\d{1,2}\s*月');

  static final RegExp _amountPattern = RegExp(
    r'(?:NT\$|NTD|\$|新台幣)?\s*(\d{1,3}(?:,\d{3})+|\d{1,9})(?:\s*元)?(?!\d)',
    caseSensitive: false,
  );

  static const List<String> _buyerKeywords = ['買方', '買受人', '買受統編'];
  static const List<String> _sellerKeywords = ['賣方', '營業人', '統一編號', '統編'];

  static const List<String> _preTaxKeywords = [
    '未稅金額',
    '未稅',
    '應稅銷售額',
    '銷售額合計',
    '銷售額',
    '銷售金額',
    '小計',
  ];

  static const List<String> _taxKeywords = [
    '營業稅',
    '稅額',
    '稅金',
  ];

  static const List<String> _totalKeywords = [
    '總計金額',
    '消費總計',
    '應付金額',
    '實付金額',
    '總計',
    '合計',
    'TOTAL',
  ];

  static const List<String> _sellerSuffixes = [
    '股份有限公司',
    '有限公司',
    '企業社',
    '實業社',
    '商行',
    '工作室',
    '分公司',
    '門市',
    '百貨',
    '超市',
    '超商',
    '藥局',
    '書局',
    '咖啡',
    '餐飲',
    '行',
    '店',
  ];

  static const List<String> _nonSellerHeaderKeywords = [
    '電子發票證明聯',
    '電子發票',
    '統一發票',
    '三聯式',
    '二聯式',
    '收銀機',
    '交易明細',
    '謝謝光臨',
    '歡迎再度光臨',
    '賣方',
    '買方',
    '統一編號',
    '統編',
    '總計',
    '合計',
    '銷售額',
    '營業稅',
    '稅額',
    '字軌',
  ];

  RecognizedInvoice extract(List<OcrTextBlock> blocks) {
    if (blocks.isEmpty) {
      return const RecognizedInvoice(source: RecognitionSource.none);
    }

    final fieldBoxes = <InvoiceFieldKey, NormalizedBoundingBox>{};

    // 1. Invoice Number
    String? invoiceNo;
    for (final block in blocks) {
      final match = _invoiceNoPattern.firstMatch(block.text);
      if (match != null) {
        final prefix = match.group(1)!.toUpperCase();
        final digits = match.group(2)!;
        invoiceNo = '$prefix-$digits';
        fieldBoxes[InvoiceFieldKey.invoiceNo] = block.boundingBox;
        break;
      }
    }

    // 2. Date (skipping bi-monthly period headers like `115年03-04月`)
    String? date;
    for (final block in blocks) {
      if (_periodHeaderPattern.hasMatch(block.text)) {
        continue;
      }
      final normalized = DateNormalizer.normalize(block.text);
      if (normalized != null) {
        date = normalized;
        fieldBoxes[InvoiceFieldKey.date] = block.boundingBox;
        break;
      }
    }

    // 3. Tax IDs (Seller & Buyer)
    String? sellerTaxId;
    String? buyerTaxId;

    for (final block in blocks) {
      final text = block.text;
      final isBuyer = _containsAny(text, _buyerKeywords);
      final isSeller = _containsAny(text, _sellerKeywords);

      if (isBuyer && buyerTaxId == null) {
        final located = _findTaxIdNear(block, blocks, invoiceNo);
        if (located != null) {
          buyerTaxId = located.value;
          fieldBoxes[InvoiceFieldKey.buyerTaxId] = located.box;
        }
        continue;
      }

      if (isSeller && sellerTaxId == null) {
        final located = _findTaxIdNear(block, blocks, invoiceNo);
        if (located != null) {
          sellerTaxId = located.value;
          fieldBoxes[InvoiceFieldKey.sellerTaxId] = located.box;
        }
      }
    }

    // Fallback: unlabelled 8-digit block passing official Taiwan MOF tax ID checksum
    if (sellerTaxId == null) {
      final fallbackTaxId = _findUnlabelledValidTaxId(
        blocks,
        invoiceNo: invoiceNo,
        excludeTaxId: buyerTaxId,
      );
      if (fallbackTaxId != null) {
        sellerTaxId = fallbackTaxId.value;
        fieldBoxes[InvoiceFieldKey.sellerTaxId] = fallbackTaxId.box;
      }
    }

    // 4. Amounts (Pre-tax, Tax, Total)
    final preTax = _extractAmountByKeywords(blocks, _preTaxKeywords);
    final tax = _extractAmountByKeywords(
      blocks,
      _taxKeywords,
      excludeKeywords: const ['未稅', '銷售額'],
    );
    var total = _extractAmountByKeywords(
      blocks,
      _totalKeywords,
      excludeKeywords: const ['未稅', '銷售額', '小計'],
    );

    // Fallback: largest explicit currency-marked amount in lower half
    total ??= _extractBottomCurrencyTotal(blocks);

    if (preTax != null) {
      fieldBoxes[InvoiceFieldKey.preTaxAmount] = preTax.box;
    }
    if (tax != null) {
      fieldBoxes[InvoiceFieldKey.taxAmount] = tax.box;
    }
    if (total != null) {
      fieldBoxes[InvoiceFieldKey.totalAmount] = total.box;
    }

    // 5. Seller Name
    final sellerName = _extractSellerName(blocks);
    if (sellerName != null) {
      fieldBoxes[InvoiceFieldKey.sellerName] = sellerName.box;
    }

    // 6. Invoice Type
    final invoiceType = _detectInvoiceType(blocks);

    final candidate = RecognizedInvoice(
      invoiceNo: invoiceNo,
      date: date,
      sellerTaxId: sellerTaxId,
      buyerTaxId: buyerTaxId,
      sellerName: sellerName?.value,
      preTaxAmount: preTax?.value,
      taxAmount: tax?.value,
      totalAmount: total?.value,
      invoiceType: invoiceType,
      source: RecognitionSource.ocr,
      fieldBoxes: Map.unmodifiable(fieldBoxes),
    );

    if (!candidate.hasAnyField && invoiceType == null) {
      return const RecognizedInvoice(source: RecognitionSource.none);
    }
    return candidate;
  }

  /// Validates an 8-digit Taiwan Business Administration Number (統一編號)
  /// using the MOF 2023+ checksum formula (weights `[1,2,1,2,1,2,4,1]`, mod 5).
  static bool isValidTaiwanTaxId(String digits) {
    if (digits.length != 8 || !RegExp(r'^\d{8}$').hasMatch(digits)) {
      return false;
    }
    const weights = [1, 2, 1, 2, 1, 2, 4, 1];
    var sum = 0;
    for (var i = 0; i < 8; i++) {
      final product = (digits.codeUnitAt(i) - 48) * weights[i];
      sum += (product ~/ 10) + (product % 10);
    }
    if (sum % 5 == 0) return true;
    return digits.codeUnitAt(6) == 55 /* '7' */ && (sum + 1) % 5 == 0;
  }

  _Located<String>? _findUnlabelledValidTaxId(
    List<OcrTextBlock> blocks, {
    required String? invoiceNo,
    required String? excludeTaxId,
  }) {
    final invoiceDigits = invoiceNo?.replaceAll('-', '');
    for (final block in blocks) {
      for (final match in _taxIdPattern.allMatches(block.text)) {
        final candidate = match.group(1)!;
        if (candidate == excludeTaxId) continue;
        if (invoiceDigits != null &&
            invoiceDigits.length == 10 &&
            candidate == invoiceDigits.substring(2)) {
          continue;
        }
        if (isValidTaiwanTaxId(candidate)) {
          return _Located(candidate, block.boundingBox);
        }
      }
    }
    return null;
  }

  static final RegExp _explicitCurrencyAmountPattern = RegExp(
    r'(?:(?:NT\$|NTD|\$|新台幣)\s*(\d{1,3}(?:,\d{3})+|\d{1,7})|(\d{1,3}(?:,\d{3})+|\d{1,7})\s*元)',
    caseSensitive: false,
  );

  _Located<int>? _extractBottomCurrencyTotal(List<OcrTextBlock> blocks) {
    _Located<int>? best;
    for (final block in blocks) {
      if (block.boundingBox.top < 0.45) continue;
      for (final match in _explicitCurrencyAmountPattern.allMatches(block.text)) {
        final raw = (match.group(1) ?? match.group(2))?.replaceAll(',', '');
        if (raw == null) continue;
        final val = int.tryParse(raw);
        if (val != null && val > 0 && (best == null || val > best.value)) {
          best = _Located(val, block.boundingBox);
        }
      }
    }
    return best;
  }

  _Located<String>? _findTaxIdNear(
    OcrTextBlock labelBlock,
    List<OcrTextBlock> allBlocks,
    String? invoiceNo,
  ) {
    final invoiceDigits = invoiceNo?.replaceAll('-', '');

    String? extractValidTaxId(String text) {
      for (final match in _taxIdPattern.allMatches(text)) {
        final candidate = match.group(1)!;
        if (invoiceDigits != null && candidate == invoiceDigits.substring(2)) {
          continue;
        }
        return candidate;
      }
      return null;
    }

    final inline = extractValidTaxId(labelBlock.text);
    if (inline != null) {
      return _Located(inline, labelBlock.boundingBox);
    }

    final neighbor = _findRightOrBelowNeighbor(labelBlock, allBlocks, (b) {
      return extractValidTaxId(b.text) != null;
    });
    if (neighbor != null) {
      final value = extractValidTaxId(neighbor.text)!;
      return _Located(value, neighbor.boundingBox);
    }
    return null;
  }

  _Located<int>? _extractAmountByKeywords(
    List<OcrTextBlock> blocks,
    List<String> keywords, {
    List<String> excludeKeywords = const [],
  }) {
    for (final block in blocks) {
      final upper = block.text.toUpperCase();
      if (!_containsAny(upper, keywords)) {
        continue;
      }
      if (excludeKeywords.isNotEmpty && _containsAny(upper, excludeKeywords)) {
        continue;
      }

      final inlineAmount = _parseAmountFromText(block.text);
      if (inlineAmount != null) {
        return _Located(inlineAmount, block.boundingBox);
      }

      final neighbor = _findRightOrBelowNeighbor(block, blocks, (b) {
        return _parseAmountFromText(b.text) != null;
      });
      if (neighbor != null) {
        final value = _parseAmountFromText(neighbor.text)!;
        return _Located(value, neighbor.boundingBox);
      }
    }
    return null;
  }

  int? _parseAmountFromText(String text) {
    // Strip dates and 8-digit tax IDs / invoice numbers before parsing amounts.
    final cleaned = text
        .replaceAll(_invoiceNoPattern, ' ')
        .replaceAll(_taxIdPattern, ' ');
    final matches = _amountPattern.allMatches(cleaned).toList();
    if (matches.isEmpty) {
      return null;
    }
    // Prefer the last numeric token on the line (e.g. `總計 $1,280`).
    final rawNum = matches.last.group(1)!.replaceAll(',', '');
    return int.tryParse(rawNum);
  }

  OcrTextBlock? _findRightOrBelowNeighbor(
    OcrTextBlock origin,
    List<OcrTextBlock> allBlocks,
    bool Function(OcrTextBlock) predicate,
  ) {
    OcrTextBlock? bestRight;
    var bestRightDist = double.infinity;

    for (final block in allBlocks) {
      if (identical(block, origin) || !predicate(block)) {
        continue;
      }
      final sameRow = (block.boundingBox.centerY - origin.boundingBox.centerY).abs() <=
          (origin.boundingBox.height * 0.9 + 0.02);
      final toRight = block.boundingBox.left >= origin.boundingBox.left - 0.02;
      if (sameRow && toRight) {
        final dist = (block.boundingBox.left - origin.boundingBox.right).abs();
        if (dist < bestRightDist) {
          bestRightDist = dist;
          bestRight = block;
        }
      }
    }
    if (bestRight != null) {
      return bestRight;
    }

    OcrTextBlock? bestBelow;
    var bestBelowDist = double.infinity;
    for (final block in allBlocks) {
      if (identical(block, origin) || !predicate(block)) {
        continue;
      }
      final below = block.boundingBox.top >= origin.boundingBox.top &&
          block.boundingBox.top <= origin.boundingBox.bottom + 0.08;
      final alignedX = (block.boundingBox.centerX - origin.boundingBox.centerX).abs() <= 0.35;
      if (below && alignedX) {
        final dist = block.boundingBox.top - origin.boundingBox.bottom;
        if (dist < bestBelowDist) {
          bestBelowDist = dist;
          bestBelow = block;
        }
      }
    }
    return bestBelow;
  }

  _Located<String>? _extractSellerName(List<OcrTextBlock> blocks) {
    // Pass 1: Look for blocks ending with or containing standard Taiwan business suffixes.
    for (final block in blocks) {
      final text = block.text.trim();
      if (text.length < 2 || _isExcludedSellerCandidate(text)) {
        continue;
      }
      for (final suffix in _sellerSuffixes) {
        if (text.endsWith(suffix) || text.contains(suffix)) {
          return _Located(text, block.boundingBox);
        }
      }
    }
    return null;
  }

  bool _isExcludedSellerCandidate(String text) {
    if (_containsAny(text, _nonSellerHeaderKeywords)) {
      return true;
    }
    if (_invoiceNoPattern.hasMatch(text) ||
        _periodHeaderPattern.hasMatch(text) ||
        DateNormalizer.normalize(text) != null) {
      return true;
    }
    return false;
  }

  String? _detectInvoiceType(List<OcrTextBlock> blocks) {
    for (final block in blocks) {
      final text = block.text;
      if (text.contains('三聯式')) {
        return '三聯式發票';
      }
      if (text.contains('二聯式')) {
        return '二聯式發票';
      }
      if (text.contains('收銀機')) {
        return '收銀機發票';
      }
      if (text.contains('電子發票')) {
        return '電子發票';
      }
    }
    return null;
  }

  bool _containsAny(String text, List<String> keywords) {
    for (final kw in keywords) {
      if (text.contains(kw)) {
        return true;
      }
    }
    return false;
  }
}

class _Located<T> {
  const _Located(this.value, this.box);
  final T value;
  final NormalizedBoundingBox box;
}
