import 'dart:math' as math;

import '../invoice_field_formatters.dart';
import 'date_normalizer.dart';
import 'recognition_models.dart';

/// Rule-based & probabilistic OCR extractor for Taiwan invoices.
///
/// Combines adjacent same-row OCR blocks, normalizes full-width characters,
/// scores candidates across the full document using context keywords, spatial
/// layout (including triplicate 三聯式 buyer-top / seller-bottom structure),
/// Taiwan MOF tax-ID checksum, Chinese formal uppercase numerals (中文大寫金額),
/// and `preTax + tax == total` arithmetic cross-checking.
class OcrKeywordExtractor {
  const OcrKeywordExtractor();

  static final RegExp _invoiceNoPattern = RegExp(
    r'(?<![A-Za-z0-9])([A-Za-z]{2})[-\s]?(\d{8})(?!\d)',
  );

  /// Tolerant invoice number pattern when an explicit hyphen is present and up
  /// to 2 OCR-confusable letters (`O/I/l/S/B`) slipped into the 8-digit part.
  static final RegExp _tolerantInvoiceNoPattern = RegExp(
    r'(?<![A-Za-z0-9])([A-Za-z]{2})-([0-9OolISsB]{8})(?![A-Za-z0-9])',
  );

  static final RegExp _taxIdPattern = RegExp(r'(?<!\d)(\d{8})(?!\d)');

  static final RegExp _periodHeaderPattern = RegExp(
    r'\d{2,3}\s*年\s*\d{1,2}\s*[-~～]\s*\d{1,2}\s*月',
  );

  static final RegExp _dateLikePattern = RegExp(
    r'(?:(?:中\s*華\s*)?民\s*國\s*)?\d{2,4}\s*[\/\-\.年]\s*\d{1,2}\s*[\/\-\.月]\s*\d{1,2}(?:\s*日)?',
  );

  static final RegExp _percentPattern = RegExp(r'\d+(?:\.\d+)?\s*%');

  static final RegExp _phonePattern = RegExp(
    r'(?:TEL|FAX|電話|傳真|手機)\s*[:：]?\s*[\(\d][\d\-\(\)\s]{6,}',
    caseSensitive: false,
  );

  static final RegExp _areaPhonePrefixPattern = RegExp(
    r'(?:0[2-9]\s*-\s*|\(0[2-9]\)\s*)$',
  );

  static final RegExp _spacedCommaNumberPattern = RegExp(
    r'(\d)(?:\s+,\s*|\s*,\s+)(\d{3})(?!\d)',
  );

  static final RegExp _amountPattern = RegExp(
    r'(?:NT\$|NTD|\$|新台幣|新臺幣)?\s*(\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.\d{1,2})?(?:\s*(?:元|TX))?(?!\d)',
    caseSensitive: false,
  );

  static final RegExp _explicitCurrencyAmountPattern = RegExp(
    r'(?:(?:NT\$|NTD|\$|新台幣|新臺幣)\s*(\d{1,3}(?:,\d{3})+|\d{1,7})(?:\.\d{1,2})?|(\d{1,3}(?:,\d{3})+|\d{1,7})(?:\.\d{1,2})?\s*(?:元|TX))',
    caseSensitive: false,
  );

  static final RegExp _eightDigitDatePattern = RegExp(
    r'^20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$',
  );

  static final RegExp _chineseUppercaseSpanPattern = RegExp(
    r'[零〇壹貳贰參叁参肆伍陸陆柒捌玖拾佰仟萬万億亿一二三四五六七八九十百千]{2,}(?=\s*(?:元|圓|整|$))',
  );

  static final RegExp _formalFinancialCharPattern = RegExp(
    r'[壹貳贰參叁参肆伍陸陆柒捌玖拾佰仟萬万億亿]',
  );

  static const List<String> _invoiceNoKeywords = [
    '發票號碼',
    '字軌號碼',
    '字軌',
    '統一發票',
  ];

  static const List<String> _dateContextKeywords = [
    '開立日期',
    '交易日期',
    '發票日期',
    '日期',
    'DATE',
  ];

  static const List<String> _dateNegativeKeywords = [
    '有效期限',
    '到期日',
    '截止日',
    '列印時間',
    '列印日期',
  ];

  static const List<String> _buyerKeywords = [
    '買方',
    '買受人',
    '買受統編',
    '買受',
    '客戶統編',
    '抬頭',
  ];

  static const List<String> _explicitSellerKeywords = [
    '賣方',
    '賣出',
    '營業人',
    '開立人',
    '統一發票專用章',
    '發票專用章',
    '專用章',
    '發票章',
    '公司章',
  ];

  static const List<String> _genericTaxIdKeywords = [
    '統一編號',
    '統編',
    '統 編',
    'BAN',
    'TAX ID',
  ];

  static const List<String> _triplicateLayoutKeywords = [
    '三聯式',
    '二聯式',
    '買受人',
    '品名',
    '總計新臺幣',
    '總計新台幣',
  ];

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
    '買受人',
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

    final normalizedBlocks = [
      for (final b in blocks)
        _NormalizedBlock(
          original: b,
          text: DateNormalizer.toHalfWidth(b.text).trim(),
        ),
    ];
    final lines = _buildLogicalLines(normalizedBlocks);
    final fieldBoxes = <InvoiceFieldKey, NormalizedBoundingBox>{};

    // 1. Invoice Number (probabilistic scoring across single blocks & merged rows)
    final invoiceNoMatch = _extractBestInvoiceNo(normalizedBlocks, lines);
    final invoiceNo = invoiceNoMatch?.value;
    if (invoiceNoMatch != null) {
      fieldBoxes[InvoiceFieldKey.invoiceNo] = invoiceNoMatch.box;
    }

    // 2. Date (probabilistic scoring across single blocks & merged rows)
    final dateMatch = _extractBestDate(normalizedBlocks, lines);
    final date = dateMatch?.value;
    if (dateMatch != null) {
      fieldBoxes[InvoiceFieldKey.date] = dateMatch.box;
    }

    // 3. Tax IDs (full-document pass + buyer/seller context + triplicate layout + MOF checksum)
    final taxIds = _extractTaxIds(
      normalizedBlocks,
      lines,
      invoiceNo: invoiceNo,
    );
    final sellerTaxId = taxIds.seller?.value;
    final buyerTaxId = taxIds.buyer?.value;
    if (taxIds.seller != null) {
      fieldBoxes[InvoiceFieldKey.sellerTaxId] = taxIds.seller!.box;
    }
    if (taxIds.buyer != null) {
      fieldBoxes[InvoiceFieldKey.buyerTaxId] = taxIds.buyer!.box;
    }

    // 4. Amounts (numeric + Chinese formal uppercase numerals + arithmetic cross-check)
    final amounts = _extractAmounts(normalizedBlocks, lines);
    if (amounts.preTax != null) {
      fieldBoxes[InvoiceFieldKey.preTaxAmount] = amounts.preTax!.box;
    }
    if (amounts.tax != null) {
      fieldBoxes[InvoiceFieldKey.taxAmount] = amounts.tax!.box;
    }
    if (amounts.total != null) {
      fieldBoxes[InvoiceFieldKey.totalAmount] = amounts.total!.box;
    }

    // 5. Seller Name
    final sellerName = _extractSellerName(normalizedBlocks);
    if (sellerName != null) {
      fieldBoxes[InvoiceFieldKey.sellerName] = sellerName.box;
    }

    // 6. Invoice Type
    final invoiceType = _detectInvoiceType(normalizedBlocks);

    final candidate = RecognizedInvoice(
      invoiceNo: invoiceNo,
      date: date,
      sellerTaxId: sellerTaxId,
      buyerTaxId: buyerTaxId,
      sellerName: sellerName?.value,
      preTaxAmount: amounts.preTax?.value,
      taxAmount: amounts.tax?.value,
      totalAmount: amounts.total?.value,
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

  /// Parses Taiwan formal Chinese uppercase numerals (中文大寫金額) such as
  /// `壹萬零伍佰元整` (`10500`), `壹仟貳佰捌拾元整` (`1280`), or
  /// `參萬伍仟元整` (`35000`).
  ///
  /// Requires at least one formal financial character (`壹貳參肆伍陸柒捌玖拾佰仟萬億`)
  /// to avoid false matches on normal prose like `統一發票` or `三聯式`.
  static int? parseChineseUppercaseAmount(String raw) {
    final text = DateNormalizer.toHalfWidth(raw);
    if (!_formalFinancialCharPattern.hasMatch(text)) {
      return null;
    }

    int? bestValue;
    for (final match in _chineseUppercaseSpanPattern.allMatches(text)) {
      final span = match.group(0)!;
      if (!_formalFinancialCharPattern.hasMatch(span)) continue;
      final parsed = _parseChineseNumeralSpan(span);
      if (parsed != null && parsed > 0) {
        if (bestValue == null || parsed > bestValue) {
          bestValue = parsed;
        }
      }
    }
    return bestValue;
  }

  static int? _parseChineseNumeralSpan(String span) {
    const digitMap = <String, int>{
      '零': 0,
      '〇': 0,
      '壹': 1,
      '一': 1,
      '貳': 2,
      '贰': 2,
      '二': 2,
      '參': 3,
      '叁': 3,
      '参': 3,
      '三': 3,
      '肆': 4,
      '四': 4,
      '伍': 5,
      '五': 5,
      '陸': 6,
      '陆': 6,
      '六': 6,
      '柒': 7,
      '七': 7,
      '捌': 8,
      '八': 8,
      '玖': 9,
      '九': 9,
    };
    const smallUnitMap = <String, int>{
      '拾': 10,
      '十': 10,
      '佰': 100,
      '百': 100,
      '仟': 1000,
      '千': 1000,
    };
    const bigUnitMap = <String, int>{
      '萬': 10000,
      '万': 10000,
      '億': 100000000,
      '亿': 100000000,
    };

    var total = 0;
    var section = 0;
    var currentDigit = 0;
    var hasCurrentDigit = false;
    var sawAnyValue = false;

    for (final rune in span.runes) {
      final ch = String.fromCharCode(rune);
      if (digitMap.containsKey(ch)) {
        final d = digitMap[ch]!;
        if (d == 0) {
          currentDigit = 0;
          hasCurrentDigit = false;
        } else {
          currentDigit = d;
          hasCurrentDigit = true;
          sawAnyValue = true;
        }
      } else if (smallUnitMap.containsKey(ch)) {
        final unit = smallUnitMap[ch]!;
        // In triplicate invoices `零萬零仟伍佰`, a `0` before a unit means 0.
        // Only treat bare `拾` at start of section as `10` (e.g. `拾伍` = 15).
        final multiplier = hasCurrentDigit
            ? currentDigit
            : (unit == 10 && section == 0 && total == 0 ? 1 : 0);
        section += multiplier * unit;
        if (multiplier > 0) sawAnyValue = true;
        currentDigit = 0;
        hasCurrentDigit = false;
      } else if (bigUnitMap.containsKey(ch)) {
        final unit = bigUnitMap[ch]!;
        section += currentDigit;
        if (section > 0) {
          total += section * unit;
          sawAnyValue = true;
        }
        section = 0;
        currentDigit = 0;
        hasCurrentDigit = false;
      }
    }

    total += section + currentDigit;
    if (!sawAnyValue || total <= 0 || total > 999999999) {
      return null;
    }
    return total;
  }

  // ---------------------------------------------------------------------------
  // Row Grouping (combine adjacent OCR blocks on the same horizontal line)
  // ---------------------------------------------------------------------------

  List<_LogicalLine> _buildLogicalLines(List<_NormalizedBlock> blocks) {
    final sorted = List<_NormalizedBlock>.of(blocks)
      ..sort((a, b) {
        final yDiff = a.box.centerY.compareTo(b.box.centerY);
        if (yDiff != 0) return yDiff;
        return a.box.left.compareTo(b.box.left);
      });

    final groups = <List<_NormalizedBlock>>[];
    for (final block in sorted) {
      List<_NormalizedBlock>? matchedGroup;
      for (final group in groups) {
        final avgY =
            group.fold<double>(0, (s, b) => s + b.box.centerY) / group.length;
        final avgH =
            group.fold<double>(0, (s, b) => s + b.box.height) / group.length;
        final tolerance = math.max(avgH, block.box.height) * 0.65 + 0.012;
        if ((block.box.centerY - avgY).abs() <= tolerance) {
          matchedGroup = group;
          break;
        }
      }
      if (matchedGroup != null) {
        matchedGroup.add(block);
      } else {
        groups.add([block]);
      }
    }

    final lines = <_LogicalLine>[];
    for (final group in groups) {
      group.sort((a, b) => a.box.left.compareTo(b.box.left));
      lines.add(_LogicalLine(group));
    }
    lines.sort((a, b) => a.boundingBox.centerY.compareTo(b.boundingBox.centerY));
    return lines;
  }

  // ---------------------------------------------------------------------------
  // 1. Invoice Number Extraction (probabilistic)
  // ---------------------------------------------------------------------------

  _Located<String>? _extractBestInvoiceNo(
    List<_NormalizedBlock> blocks,
    List<_LogicalLine> lines,
  ) {
    _ScoredCandidate<String>? best;

    void consider(String raw, NormalizedBoundingBox box, String rowContext) {
      // Strict match first
      for (final m in _invoiceNoPattern.allMatches(raw)) {
        final formatted =
            '${m.group(1)!.toUpperCase()}-${m.group(2)!}';
        var score = 80;
        if (m.group(0)!.contains('-')) score += 10;
        if (_containsAny(rowContext, _invoiceNoKeywords)) score += 25;
        if (box.centerY < 0.45) score += 15;
        if (_containsAny(rowContext.toUpperCase(), const ['TEL', 'FAX', '電話', '傳真'])) {
          score -= 35;
        }
        if (best == null || score > best!.score) {
          best = _ScoredCandidate(formatted, box, score);
        }
      }

      // Tolerant OCR confusion repair when explicit hyphen exists
      for (final m in _tolerantInvoiceNoPattern.allMatches(raw)) {
        final prefix = m.group(1)!.toUpperCase();
        final rawDigits = m.group(2)!;
        final realDigitCount = RegExp(r'\d').allMatches(rawDigits).length;
        if (realDigitCount < 6) continue;
        final repaired = rawDigits
            .replaceAll('O', '0')
            .replaceAll('o', '0')
            .replaceAll('I', '1')
            .replaceAll('l', '1')
            .replaceAll('S', '5')
            .replaceAll('s', '5')
            .replaceAll('B', '8');
        if (!RegExp(r'^\d{8}$').hasMatch(repaired)) continue;
        final formatted = '$prefix-$repaired';
        var score = 65;
        if (_containsAny(rowContext, _invoiceNoKeywords)) score += 25;
        if (box.centerY < 0.45) score += 15;
        if (best == null || score > best!.score) {
          best = _ScoredCandidate(formatted, box, score);
        }
      }
    }

    for (final line in lines) {
      for (final b in line.blocks) {
        consider(b.text, b.box, line.joinedText);
      }
      if (line.blocks.length > 1) {
        consider(line.joinedText, line.boundingBox, line.joinedText);
        consider(line.compactText, line.boundingBox, line.joinedText);
      }
    }

    if (best == null) return null;
    return _Located(
      InvoiceFieldNormalizer.normalizeInvoiceNo(best!.value),
      best!.box,
    );
  }

  // ---------------------------------------------------------------------------
  // 2. Date Extraction (probabilistic)
  // ---------------------------------------------------------------------------

  _Located<String>? _extractBestDate(
    List<_NormalizedBlock> blocks,
    List<_LogicalLine> lines,
  ) {
    _ScoredCandidate<String>? best;

    void consider(
      String text,
      NormalizedBoundingBox box,
      String contextText,
    ) {
      // Strip bi-monthly period headers like `115年03-04月` without discarding
      // a valid date that might appear on the same merged row.
      final cleaned = text.replaceAll(_periodHeaderPattern, ' ').trim();
      if (cleaned.isEmpty) return;

      final match = DateNormalizer.extractBest(cleaned);
      if (match == null) return;

      var score = match.score;
      final upperCtx = contextText.toUpperCase();
      if (contextText.contains('中華民國') || contextText.contains('民國')) {
        score += 25;
      }
      if (_containsAny(upperCtx, _dateContextKeywords)) {
        score += 15;
      }
      if (box.centerY < 0.55) {
        score += 10;
      }
      if (_containsAny(contextText, _dateNegativeKeywords)) {
        score -= 30;
      }

      if (best == null || score > best!.score) {
        best = _ScoredCandidate(match.date, box, score);
      }
    }

    for (var i = 0; i < lines.length; i++) {
      final line = lines[i];
      final prevText = i > 0 ? lines[i - 1].joinedText : '';
      final rowContext = '$prevText ${line.joinedText}';

      // Prefer exact single-block bounding box when the date lives in one block
      for (final b in line.blocks) {
        consider(b.text, b.box, rowContext);
      }
      // Also check merged row for split OCR blocks (`中華民國` + `115年` + `03月` + `18日`)
      if (line.blocks.length > 1) {
        consider(line.joinedText, line.boundingBox, rowContext);
        consider(line.compactText, line.boundingBox, rowContext);
      }
      // Check adjacent vertical pair (`中華民國` on line i, `115年03月18日` on line i+1)
      if (i + 1 < lines.length &&
          (line.joinedText.contains('中華民國') ||
              line.joinedText.contains('民國'))) {
        final nextLine = lines[i + 1];
        if (nextLine.boundingBox.top - line.boundingBox.bottom <= 0.08) {
          consider(
            '${line.joinedText} ${nextLine.joinedText}',
            nextLine.boundingBox,
            '${line.joinedText} ${nextLine.joinedText}',
          );
        }
      }
    }

    return best == null ? null : _Located(best!.value, best!.box);
  }

  // ---------------------------------------------------------------------------
  // 3. Tax ID Extraction (full-document pass + buyer/seller + triplicate layout)
  // ---------------------------------------------------------------------------

  ({ _Located<String>? seller, _Located<String>? buyer }) _extractTaxIds(
    List<_NormalizedBlock> blocks,
    List<_LogicalLine> lines, {
    required String? invoiceNo,
  }) {
    final invoiceDigits = invoiceNo?.replaceAll('-', '');
    final invoiceTail8 = (invoiceDigits != null && invoiceDigits.length == 10)
        ? invoiceDigits.substring(2)
        : null;

    final fullText = lines.map((l) => l.joinedText).join(' ');
    final isTriplicateLayout = _containsAny(fullText, _triplicateLayoutKeywords);

    final candidates = <_TaxIdCandidate>[];

    for (var i = 0; i < lines.length; i++) {
      final line = lines[i];
      final prevLine =
          i > 0 && (line.boundingBox.top - lines[i - 1].boundingBox.bottom <= 0.09)
              ? lines[i - 1]
              : null;
      final nextLine = i + 1 < lines.length &&
              (lines[i + 1].boundingBox.top - line.boundingBox.bottom <= 0.09)
          ? lines[i + 1]
          : null;

      void collectFrom(
        String text,
        NormalizedBoundingBox box, {
        required String sameBlockText,
      }) {
        final stripped = text.replaceAll(_phonePattern, ' ');
        for (final match in _taxIdPattern.allMatches(stripped)) {
          final digits = match.group(1)!;
          if (digits == invoiceTail8) continue;
          if (_eightDigitDatePattern.hasMatch(digits)) continue;
          final before = stripped.substring(0, match.start);
          if (_areaPhonePrefixPattern.hasMatch(before)) continue;

          final validChecksum = isValidTaiwanTaxId(digits);
          final sameUpper = sameBlockText.toUpperCase();
          final rowUpper = line.joinedText.toUpperCase();
          final prevText = prevLine?.joinedText ?? '';
          final nextText = nextLine?.joinedText ?? '';
          final adjacentText = '$prevText $nextText';

          final explicitSellerSame =
              _containsAny(sameBlockText, _explicitSellerKeywords);
          final explicitBuyerSame =
              _containsAny(sameBlockText, _buyerKeywords);
          final explicitSellerRow =
              _containsAny(line.joinedText, _explicitSellerKeywords);
          final explicitBuyerRow =
              _containsAny(line.joinedText, _buyerKeywords);
          final explicitSellerAdj =
              _containsAny(adjacentText, _explicitSellerKeywords);
          final explicitBuyerAdj = _containsAny(adjacentText, _buyerKeywords);

          final hasGenericSame =
              _containsAny(sameUpper, _genericTaxIdKeywords);
          final hasGenericRow = _containsAny(rowUpper, _genericTaxIdKeywords);
          final hasGenericAdj =
              _containsAny(adjacentText.toUpperCase(), _genericTaxIdKeywords);
          final hasAnyLabel = explicitSellerSame ||
              explicitBuyerSame ||
              explicitSellerRow ||
              explicitBuyerRow ||
              hasGenericSame ||
              hasGenericRow ||
              hasGenericAdj;

          var sellerScore = validChecksum ? 35 : -25;
          var buyerScore = validChecksum ? 35 : -25;

          // Explicit same-block label is strongest (handles `賣方 22555003` and
          // `買方 24536806` sitting on the exact same row!).
          if (explicitSellerSame) {
            sellerScore += 95;
            buyerScore -= 40;
          } else if (explicitBuyerSame) {
            buyerScore += 95;
            sellerScore -= 40;
          } else {
            // Check row-level labels only when the row doesn't contain BOTH
            // buyer and seller labels simultaneously.
            if (explicitSellerRow && !explicitBuyerRow) {
              sellerScore += 80;
              buyerScore -= 30;
            } else if (explicitBuyerRow && !explicitSellerRow) {
              buyerScore += 80;
              sellerScore -= 30;
            }

            if (explicitSellerAdj && !explicitBuyerAdj) {
              sellerScore += 40;
            } else if (explicitBuyerAdj && !explicitSellerAdj) {
              buyerScore += 40;
            }
          }

          if (hasGenericSame || hasGenericRow) {
            sellerScore += 25;
            buyerScore += 25;
          } else if (hasGenericAdj) {
            sellerScore += 15;
            buyerScore += 15;
          }

          // Triplicate invoice spatial prior: buyer is at the top, seller is at the bottom.
          if (isTriplicateLayout && !explicitSellerSame && !explicitBuyerSame) {
            if (box.centerY < 0.42) {
              buyerScore += 25;
            } else if (box.centerY > 0.55) {
              sellerScore += 25;
            }
          }

          candidates.add(
            _TaxIdCandidate(
              digits: digits,
              box: box,
              sellerScore: sellerScore,
              buyerScore: buyerScore,
              validChecksum: validChecksum,
              hasAnyLabel: hasAnyLabel,
              explicitBuyer: explicitBuyerSame ||
                  (explicitBuyerRow && !explicitSellerRow),
              explicitSeller: explicitSellerSame ||
                  (explicitSellerRow && !explicitBuyerRow),
            ),
          );
        }
      }

      for (final b in line.blocks) {
        collectFrom(b.text, b.box, sameBlockText: b.text);
      }
    }

    if (candidates.isEmpty) {
      return (seller: null, buyer: null);
    }

    // Deduplicate by digits, keeping the highest-evidence occurrence.
    final byDigits = <String, _TaxIdCandidate>{};
    for (final c in candidates) {
      final existing = byDigits[c.digits];
      if (existing == null ||
          math.max(c.sellerScore, c.buyerScore) >
              math.max(existing.sellerScore, existing.buyerScore)) {
        byDigits[c.digits] = c;
      }
    }
    final unique = byDigits.values.toList();

    // Multi-tax-ID vertical tie-breaker: when 2+ valid tax IDs exist without
    // explicit 買/賣 labels, top = buyer and bottom = seller.
    if (unique.length >= 2) {
      unique.sort((a, b) => a.box.centerY.compareTo(b.box.centerY));
      final topMost = unique.first;
      final bottomMost = unique.last;
      if (!topMost.explicitSeller && !bottomMost.explicitBuyer) {
        topMost.buyerScore += 15;
        bottomMost.sellerScore += 15;
      }
    } else if (unique.length == 1 && !unique.first.explicitBuyer) {
      // Single tax ID on a standard B2C receipt is almost always the seller.
      unique.first.sellerScore += 20;
    }

    // Resolve buyer first if clearly buyer-leaning
    _TaxIdCandidate? buyer;
    for (final c in unique) {
      if (!c.hasAnyLabel && !c.validChecksum) continue;
      if (c.buyerScore > c.sellerScore && c.buyerScore >= 40) {
        if (buyer == null || c.buyerScore > buyer.buyerScore) {
          buyer = c;
        }
      }
    }

    // Resolve seller from remaining candidates
    _TaxIdCandidate? seller;
    for (final c in unique) {
      if (buyer != null && c.digits == buyer.digits) continue;
      if (!c.hasAnyLabel && !c.validChecksum) continue;
      // Unlabeled candidates must pass Taiwan MOF checksum
      if (!c.hasAnyLabel && !c.validChecksum) continue;
      if (c.sellerScore >= 0 || c.hasAnyLabel) {
        if (seller == null || c.sellerScore > seller.sellerScore) {
          seller = c;
        }
      }
    }

    // If buyer was assigned only by weak spatial prior (not explicit buyer label)
    // and there is NO other candidate for seller, promote it to seller.
    if (seller == null && buyer != null && !buyer.explicitBuyer) {
      seller = buyer;
      buyer = null;
    }

    return (
      seller: seller == null ? null : _Located(seller.digits, seller.box),
      buyer: buyer == null ? null : _Located(buyer.digits, buyer.box),
    );
  }

  // ---------------------------------------------------------------------------
  // 4. Amount Extraction (numeric + Chinese uppercase + arithmetic cross-check)
  // ---------------------------------------------------------------------------

  ({
    _Located<int>? preTax,
    _Located<int>? tax,
    _Located<int>? total,
  }) _extractAmounts(
    List<_NormalizedBlock> blocks,
    List<_LogicalLine> lines,
  ) {
    final preTax = _extractAmountByKeywords(blocks, lines, _preTaxKeywords);
    var tax = _extractAmountByKeywords(
      blocks,
      lines,
      _taxKeywords,
      excludeKeywords: const ['未稅', '銷售額'],
    );
    var total = _extractAmountByKeywords(
      blocks,
      lines,
      _totalKeywords,
      excludeKeywords: const ['未稅', '銷售額', '小計'],
      preferBottomMost: true,
      minYHint: tax?.box.centerY ?? preTax?.box.centerY,
    );

    // Chinese formal uppercase amount reference (三聯式發票中文大寫總計)
    final chineseTotal = _extractChineseUppercaseTotal(lines);

    // Fallback: largest explicit currency-marked amount in lower half
    total ??= _extractBottomCurrencyTotal(blocks);

    // Probabilistic reconciliation using Chinese uppercase & arithmetic invariant
    if (chineseTotal != null) {
      if (total == null) {
        total = chineseTotal;
      } else if (preTax != null &&
          tax != null &&
          preTax.value + tax.value == chineseTotal.value &&
          total.value != chineseTotal.value) {
        // Both arithmetic invariant AND Chinese uppercase agree -> override noisy numeric total
        total = chineseTotal;
      } else if (total.value <= 0) {
        total = chineseTotal;
      }
    }

    // Arithmetic invariant reconciliation (`preTax + tax == total`)
    if (total == null && preTax != null && tax != null && preTax.value > 0) {
      total = _Located(preTax.value + tax.value, preTax.box);
    } else if (tax == null &&
        total != null &&
        preTax != null &&
        total.value >= preTax.value &&
        preTax.value > 0) {
      final diff = total.value - preTax.value;
      // Only fill derived tax when consistent with Taiwan 0% or ~5% VAT
      if (diff == 0 || (diff - (preTax.value * 0.05)).abs() <= 2) {
        tax = _Located(diff, total.box);
      }
    }

    return (preTax: preTax, tax: tax, total: total);
  }

  _Located<int>? _extractChineseUppercaseTotal(List<_LogicalLine> lines) {
    _ScoredCandidate<int>? best;
    for (final line in lines) {
      final value = parseChineseUppercaseAmount(line.joinedText) ??
          parseChineseUppercaseAmount(line.compactText);
      if (value == null || value <= 0) continue;
      var score = 70;
      if (_containsAny(
        line.joinedText,
        const ['總計新臺幣', '總計新台幣', '新臺幣', '新台幣', '總計', '合計', '大寫'],
      )) {
        score += 30;
      }
      if (line.boundingBox.centerY >= 0.5) {
        score += 15;
      }
      if (best == null || score > best.score) {
        best = _ScoredCandidate(value, line.boundingBox, score);
      }
    }
    return best == null ? null : _Located(best.value, best.box);
  }

  _Located<int>? _extractBottomCurrencyTotal(List<_NormalizedBlock> blocks) {
    _Located<int>? best;
    for (final block in blocks) {
      if (block.box.top < 0.45) continue;
      final prepared = _prepareAmountText(block.text);
      for (final match in _explicitCurrencyAmountPattern.allMatches(prepared)) {
        final raw = (match.group(1) ?? match.group(2))?.replaceAll(',', '');
        if (raw == null) continue;
        final val = int.tryParse(raw);
        if (val != null && val > 0 && (best == null || val > best.value)) {
          best = _Located(val, block.box);
        }
      }
    }
    return best;
  }

  _Located<int>? _extractAmountByKeywords(
    List<_NormalizedBlock> blocks,
    List<_LogicalLine> lines,
    List<String> keywords, {
    List<String> excludeKeywords = const [],
    bool preferBottomMost = false,
    double? minYHint,
  }) {
    _ScoredCandidate<int>? best;

    void consider(int value, NormalizedBoundingBox box, int score) {
      if (value < 0) return;
      var adjustedScore = score;
      if (preferBottomMost) {
        // On triplicate invoices, line-item subtotals appear in the middle,
        // while the true grand total sits at the bottom after 銷售額合計 & 營業稅.
        adjustedScore += (box.centerY * 20).round();
        if (minYHint != null && box.centerY >= minYHint - 0.01) {
          adjustedScore += 18;
        }
      }
      if (best == null ||
          adjustedScore > best!.score ||
          (preferBottomMost &&
              adjustedScore == best!.score &&
              box.centerY > best!.box.centerY)) {
        best = _ScoredCandidate(value, box, adjustedScore);
      }
    }

    for (final block in blocks) {
      final upper = block.text.toUpperCase();
      if (!_containsAny(upper, keywords)) continue;
      if (excludeKeywords.isNotEmpty && _containsAny(upper, excludeKeywords)) {
        continue;
      }

      final inlineAmount = _parseAmountFromText(block.text);
      if (inlineAmount != null) {
        final posBonus = block.box.centerY >= 0.45 ? 15 : 0;
        consider(inlineAmount, block.box, 90 + posBonus);
        continue;
      }

      final neighbor = _findRightOrBelowNeighbor(block, blocks, (b) {
        return _parseAmountFromText(b.text) != null;
      });
      if (neighbor != null) {
        final value = _parseAmountFromText(neighbor.text)!;
        final posBonus = neighbor.box.centerY >= 0.45 ? 15 : 0;
        consider(value, neighbor.box, 80 + posBonus);
      }
    }

    // Also scan merged logical rows when keyword + amount were split into
    // multiple horizontal blocks (e.g., `總` + `計` + `1,280`).
    if (best == null) {
      for (final line in lines) {
        final upper = line.joinedText.toUpperCase();
        if (!_containsAny(upper, keywords)) continue;
        if (excludeKeywords.isNotEmpty &&
            _containsAny(upper, excludeKeywords)) {
          continue;
        }
        final amount = _parseAmountFromText(line.joinedText);
        if (amount != null) {
          final posBonus = line.boundingBox.centerY >= 0.45 ? 15 : 0;
          consider(amount, line.blocks.last.box, 70 + posBonus);
        }
      }
    }

    return best == null ? null : _Located(best!.value, best!.box);
  }

  String _prepareAmountText(String text) {
    var cleaned = DateNormalizer.toHalfWidth(text)
        .replaceAll(_invoiceNoPattern, ' ')
        .replaceAll(_dateLikePattern, ' ')
        .replaceAll(_phonePattern, ' ')
        .replaceAll(_taxIdPattern, ' ')
        .replaceAll(_percentPattern, ' ');
    // Collapse OCR spaces around thousands commas (`1, 280` -> `1,280`).
    while (_spacedCommaNumberPattern.hasMatch(cleaned)) {
      cleaned = cleaned.replaceAllMapped(
        _spacedCommaNumberPattern,
        (m) => '${m.group(1)},${m.group(2)}',
      );
    }
    return cleaned;
  }

  int? _parseAmountFromText(String text) {
    final cleaned = _prepareAmountText(text);
    final matches = _amountPattern.allMatches(cleaned).toList();
    if (matches.isEmpty) {
      return null;
    }
    // Prefer the last numeric token on the line (e.g. `總計 $1,280`).
    final rawNum = matches.last.group(1)!.replaceAll(',', '');
    return int.tryParse(rawNum);
  }

  _NormalizedBlock? _findRightOrBelowNeighbor(
    _NormalizedBlock origin,
    List<_NormalizedBlock> allBlocks,
    bool Function(_NormalizedBlock) predicate,
  ) {
    _NormalizedBlock? bestRight;
    var bestRightDist = double.infinity;

    for (final block in allBlocks) {
      if (identical(block, origin) || !predicate(block)) {
        continue;
      }
      final sameRow = (block.box.centerY - origin.box.centerY).abs() <=
          (origin.box.height * 0.9 + 0.02);
      final toRight = block.box.left >= origin.box.left - 0.02;
      if (sameRow && toRight) {
        final dist = (block.box.left - origin.box.right).abs();
        if (dist < bestRightDist) {
          bestRightDist = dist;
          bestRight = block;
        }
      }
    }
    if (bestRight != null) {
      return bestRight;
    }

    _NormalizedBlock? bestBelow;
    var bestBelowDist = double.infinity;
    for (final block in allBlocks) {
      if (identical(block, origin) || !predicate(block)) {
        continue;
      }
      final below = block.box.top >= origin.box.top &&
          block.box.top <= origin.box.bottom + 0.08;
      final alignedX =
          (block.box.centerX - origin.box.centerX).abs() <= 0.35;
      if (below && alignedX) {
        final dist = block.box.top - origin.box.bottom;
        if (dist < bestBelowDist) {
          bestBelowDist = dist;
          bestBelow = block;
        }
      }
    }
    return bestBelow;
  }

  // ---------------------------------------------------------------------------
  // 5. Seller Name & 6. Invoice Type
  // ---------------------------------------------------------------------------

  _Located<String>? _extractSellerName(List<_NormalizedBlock> blocks) {
    for (final block in blocks) {
      final text = block.text;
      if (text.length < 2 || _isExcludedSellerCandidate(text)) {
        continue;
      }
      for (final suffix in _sellerSuffixes) {
        if (text.endsWith(suffix) || text.contains(suffix)) {
          return _Located(text, block.box);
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

  String? _detectInvoiceType(List<_NormalizedBlock> blocks) {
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

class _NormalizedBlock {
  const _NormalizedBlock({required this.original, required this.text});

  final OcrTextBlock original;
  final String text;

  NormalizedBoundingBox get box => original.boundingBox;
}

class _LogicalLine {
  _LogicalLine(this.blocks)
      : joinedText = blocks.map((b) => b.text).join(' '),
        compactText = blocks.map((b) => b.text).join(),
        boundingBox = _unionBoxes(blocks);

  final List<_NormalizedBlock> blocks;
  final String joinedText;
  final String compactText;
  final NormalizedBoundingBox boundingBox;

  static NormalizedBoundingBox _unionBoxes(List<_NormalizedBlock> blocks) {
    var minLeft = double.infinity;
    var minTop = double.infinity;
    var maxRight = 0.0;
    var maxBottom = 0.0;
    for (final b in blocks) {
      if (b.box.left < minLeft) minLeft = b.box.left;
      if (b.box.top < minTop) minTop = b.box.top;
      if (b.box.right > maxRight) maxRight = b.box.right;
      if (b.box.bottom > maxBottom) maxBottom = b.box.bottom;
    }
    return NormalizedBoundingBox(
      left: minLeft.clamp(0.0, 1.0),
      top: minTop.clamp(0.0, 1.0),
      width: (maxRight - minLeft).clamp(0.0, 1.0),
      height: (maxBottom - minTop).clamp(0.0, 1.0),
    );
  }
}

class _TaxIdCandidate {
  _TaxIdCandidate({
    required this.digits,
    required this.box,
    required this.sellerScore,
    required this.buyerScore,
    required this.validChecksum,
    required this.hasAnyLabel,
    required this.explicitBuyer,
    required this.explicitSeller,
  });

  final String digits;
  final NormalizedBoundingBox box;
  int sellerScore;
  int buyerScore;
  final bool validChecksum;
  final bool hasAnyLabel;
  final bool explicitBuyer;
  final bool explicitSeller;
}

class _ScoredCandidate<T> {
  const _ScoredCandidate(this.value, this.box, this.score);
  final T value;
  final NormalizedBoundingBox box;
  final int score;
}

class _Located<T> {
  const _Located(this.value, this.box);
  final T value;
  final NormalizedBoundingBox box;
}
