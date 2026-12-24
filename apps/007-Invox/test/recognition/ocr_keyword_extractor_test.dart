import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/invoice_field_formatters.dart';
import 'package:invox/domain/recognition/date_normalizer.dart';
import 'package:invox/domain/recognition/ocr_keyword_extractor.dart';
import 'package:invox/domain/recognition/recognition_models.dart';

void main() {
  group('OcrKeywordExtractor', () {
    const extractor = OcrKeywordExtractor();

    test('extracts e-invoice fields from noisy OCR blocks and preserves bounding boxes', () {
      const sellerBox = NormalizedBoundingBox(left: 0.10, top: 0.05, width: 0.80, height: 0.06);
      const invoiceBox = NormalizedBoundingBox(left: 0.15, top: 0.22, width: 0.70, height: 0.07);
      const dateBox = NormalizedBoundingBox(left: 0.10, top: 0.30, width: 0.50, height: 0.05);
      const sellerTaxBox = NormalizedBoundingBox(left: 0.10, top: 0.38, width: 0.45, height: 0.05);
      const buyerTaxBox = NormalizedBoundingBox(left: 0.56, top: 0.38, width: 0.40, height: 0.05);
      const totalBox = NormalizedBoundingBox(left: 0.55, top: 0.48, width: 0.35, height: 0.06);

      final blocks = [
        const OcrTextBlock(text: '統一超商股份有限公司', boundingBox: sellerBox),
        const OcrTextBlock(
          text: '電子發票證明聯',
          boundingBox: NormalizedBoundingBox(left: 0.2, top: 0.12, width: 0.6, height: 0.05),
        ),
        const OcrTextBlock(
          text: '115年03-04月',
          boundingBox: NormalizedBoundingBox(left: 0.2, top: 0.17, width: 0.5, height: 0.04),
        ),
        const OcrTextBlock(text: 'AB-12345678', boundingBox: invoiceBox),
        const OcrTextBlock(text: '2026-03-18 14:22:09', boundingBox: dateBox),
        const OcrTextBlock(text: '賣方 22555003', boundingBox: sellerTaxBox),
        const OcrTextBlock(text: '買方 24536806', boundingBox: buyerTaxBox),
        const OcrTextBlock(
          text: '總計',
          boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.48, width: 0.20, height: 0.06),
        ),
        const OcrTextBlock(text: r'$1,280', boundingBox: totalBox),
      ];

      final result = extractor.extract(blocks);

      expect(result.source, RecognitionSource.ocr);
      expect(result.sellerName, '統一超商股份有限公司');
      expect(result.invoiceNo, 'AB-12345678');
      expect(result.date, '2026-03-18');
      expect(result.sellerTaxId, '22555003');
      expect(result.buyerTaxId, '24536806');
      expect(result.totalAmount, 1280);
      expect(result.preTaxAmount, isNull);
      expect(result.taxAmount, isNull);
      expect(result.invoiceType, '電子發票');

      // Preserves exact bounding boxes for live AR overlay
      expect(result.fieldBoxes[InvoiceFieldKey.sellerName], sellerBox);
      expect(result.fieldBoxes[InvoiceFieldKey.invoiceNo], invoiceBox);
      expect(result.fieldBoxes[InvoiceFieldKey.date], dateBox);
      expect(result.fieldBoxes[InvoiceFieldKey.sellerTaxId], sellerTaxBox);
      expect(result.fieldBoxes[InvoiceFieldKey.buyerTaxId], buyerTaxBox);
      expect(result.fieldBoxes[InvoiceFieldKey.totalAmount], totalBox);
    });

    test('extracts triplicate (三聯式) invoice with ROC date, pre-tax, tax, and total', () {
      const preTaxBox = NormalizedBoundingBox(left: 0.60, top: 0.62, width: 0.30, height: 0.05);
      const taxBox = NormalizedBoundingBox(left: 0.60, top: 0.68, width: 0.30, height: 0.05);
      const totalBox = NormalizedBoundingBox(left: 0.60, top: 0.74, width: 0.30, height: 0.05);

      final blocks = [
        const OcrTextBlock(
          text: '三聯式統一發票',
          boundingBox: NormalizedBoundingBox(left: 0.25, top: 0.04, width: 0.50, height: 0.05),
        ),
        const OcrTextBlock(
          text: '大安文具行',
          boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.10, width: 0.45, height: 0.05),
        ),
        const OcrTextBlock(
          text: '字軌號碼 ef98765432',
          boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.18, width: 0.55, height: 0.05),
        ),
        const OcrTextBlock(
          text: '中華民國 115年03月25日',
          boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.25, width: 0.55, height: 0.05),
        ),
        const OcrTextBlock(
          text: '統一編號：12345678',
          boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.32, width: 0.50, height: 0.05),
        ),
        const OcrTextBlock(
          text: '買受人統編: 87654321',
          boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.38, width: 0.50, height: 0.05),
        ),
        const OcrTextBlock(text: r'銷售額合計 NT$ 10,000', boundingBox: preTaxBox),
        const OcrTextBlock(text: '營業稅 500元', boundingBox: taxBox),
        const OcrTextBlock(text: r'總計金額: $10,500', boundingBox: totalBox),
      ];

      final result = extractor.extract(blocks);

      expect(result.invoiceType, '三聯式發票');
      expect(result.sellerName, '大安文具行');
      expect(result.invoiceNo, 'EF-98765432');
      expect(result.date, '2026-03-25');
      expect(result.sellerTaxId, '12345678');
      expect(result.buyerTaxId, '87654321');
      expect(result.preTaxAmount, 10000);
      expect(result.taxAmount, 500);
      expect(result.totalAmount, 10500);
      expect(result.fieldBoxes[InvoiceFieldKey.preTaxAmount], preTaxBox);
      expect(result.fieldBoxes[InvoiceFieldKey.taxAmount], taxBox);
      expect(result.fieldBoxes[InvoiceFieldKey.totalAmount], totalBox);
    });

    test('handles empty or noisy non-invoice OCR blocks safely without throwing', () {
      final emptyResult = extractor.extract(const []);
      expect(emptyResult.hasAnyField, isFalse);
      expect(emptyResult.source, RecognitionSource.none);

      final noisyResult = extractor.extract(const [
        OcrTextBlock(
          text: '謝謝光臨 歡迎再度光臨',
          boundingBox: NormalizedBoundingBox(left: 0.1, top: 0.8, width: 0.8, height: 0.05),
        ),
        OcrTextBlock(
          text: '115年03-04月',
          boundingBox: NormalizedBoundingBox(left: 0.2, top: 0.2, width: 0.5, height: 0.05),
        ),
      ]);
      expect(noisyResult.date, isNull);
      expect(noisyResult.invoiceNo, isNull);
      expect(noisyResult.totalAmount, isNull);
    });

    test('falls back to checksum-valid Taiwan tax ID and bottom currency amount when labels are missing', () {
      const taxBox = NormalizedBoundingBox(left: 0.12, top: 0.36, width: 0.30, height: 0.05);
      const totalBox = NormalizedBoundingBox(left: 0.55, top: 0.72, width: 0.32, height: 0.06);

      final result = extractor.extract(const [
        OcrTextBlock(
          text: '星巴克台北門市',
          boundingBox: NormalizedBoundingBox(left: 0.15, top: 0.08, width: 0.65, height: 0.06),
        ),
        OcrTextBlock(
          // Invalid checksum 8-digit serial number should be ignored
          text: '11111111',
          boundingBox: NormalizedBoundingBox(left: 0.12, top: 0.28, width: 0.30, height: 0.05),
        ),
        OcrTextBlock(
          // Valid Taiwan MOF tax ID (24536806) without explicit label
          text: '24536806',
          boundingBox: taxBox,
        ),
        OcrTextBlock(
          text: '拿鐵咖啡',
          boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.55, width: 0.35, height: 0.05),
        ),
        OcrTextBlock(
          text: r'$155',
          boundingBox: NormalizedBoundingBox(left: 0.65, top: 0.55, width: 0.20, height: 0.05),
        ),
        OcrTextBlock(
          text: r'NT$ 450',
          boundingBox: totalBox,
        ),
      ]);

      expect(result.sellerName, '星巴克台北門市');
      expect(result.sellerTaxId, '24536806');
      expect(result.fieldBoxes[InvoiceFieldKey.sellerTaxId], taxBox);
      expect(result.totalAmount, 450);
      expect(result.fieldBoxes[InvoiceFieldKey.totalAmount], totalBox);
    });

    test(
      'merges adjacent same-row OCR blocks for split ROC date, split invoice number, and spaced-comma/decimal amounts',
      () {
        final result = extractor.extract(const [
          OcrTextBlock(
            text: 'AB',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.10, width: 0.10, height: 0.05),
          ),
          OcrTextBlock(
            text: '12345678',
            boundingBox: NormalizedBoundingBox(left: 0.22, top: 0.10, width: 0.30, height: 0.05),
          ),
          OcrTextBlock(
            text: '中華民國',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.20, width: 0.18, height: 0.05),
          ),
          OcrTextBlock(
            text: '１１５年',
            boundingBox: NormalizedBoundingBox(left: 0.30, top: 0.20, width: 0.14, height: 0.05),
          ),
          OcrTextBlock(
            text: '04月',
            boundingBox: NormalizedBoundingBox(left: 0.46, top: 0.20, width: 0.10, height: 0.05),
          ),
          OcrTextBlock(
            text: '05日',
            boundingBox: NormalizedBoundingBox(left: 0.58, top: 0.20, width: 0.10, height: 0.05),
          ),
          OcrTextBlock(
            text: '營業稅 5% 64',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.65, width: 0.50, height: 0.05),
          ),
          OcrTextBlock(
            text: '總計 NT\$ 1, 280.00',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.72, width: 0.55, height: 0.05),
          ),
        ]);

        expect(result.invoiceNo, 'AB-12345678');
        expect(result.date, '2026-04-05');
        expect(result.taxAmount, 64);
        expect(result.totalAmount, 1280);
      },
    );

    test(
      'distinguishes buyer tax ID at top from seller tax ID at bottom on triplicate invoice and uses Chinese uppercase total',
      () {
        final result = extractor.extract(const [
          OcrTextBlock(
            text: '三聯式統一發票',
            boundingBox: NormalizedBoundingBox(left: 0.25, top: 0.04, width: 0.50, height: 0.05),
          ),
          OcrTextBlock(
            text: 'CD-1234O67l',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.10, width: 0.40, height: 0.05),
          ),
          OcrTextBlock(
            text: '買受人：甲乙科技有限公司',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.17, width: 0.60, height: 0.05),
          ),
          OcrTextBlock(
            text: '統一編號：24536806',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.23, width: 0.50, height: 0.05),
          ),
          OcrTextBlock(
            text: '品名 數量 單價 金額',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.38, width: 0.80, height: 0.05),
          ),
          OcrTextBlock(
            text: '銷售額合計 10,000',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.62, width: 0.55, height: 0.05),
          ),
          OcrTextBlock(
            text: '營業稅 500',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.68, width: 0.45, height: 0.05),
          ),
          OcrTextBlock(
            text: '總計新臺幣 壹萬零伍佰元整',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.75, width: 0.75, height: 0.05),
          ),
          OcrTextBlock(
            text: 'TEL: 02-23456789',
            boundingBox: NormalizedBoundingBox(left: 0.10, top: 0.83, width: 0.50, height: 0.04),
          ),
          OcrTextBlock(
            text: '統一發票專用章 22555003',
            boundingBox: NormalizedBoundingBox(left: 0.50, top: 0.88, width: 0.45, height: 0.05),
          ),
        ]);

        expect(result.invoiceNo, 'CD-12340671');
        expect(result.buyerTaxId, '24536806');
        expect(result.sellerTaxId, '22555003');
        expect(result.preTaxAmount, 10000);
        expect(result.taxAmount, 500);
        expect(result.totalAmount, 10500);
      },
    );

    test('parses Taiwan formal Chinese uppercase amounts accurately', () {
      expect(
        OcrKeywordExtractor.parseChineseUppercaseAmount('總計新臺幣 壹萬零伍佰元整'),
        10500,
      );
      expect(
        OcrKeywordExtractor.parseChineseUppercaseAmount('壹仟貳佰捌拾元整'),
        1280,
      );
      expect(
        OcrKeywordExtractor.parseChineseUppercaseAmount('零萬零仟伍佰貳拾元整'),
        520,
      );
      expect(
        OcrKeywordExtractor.parseChineseUppercaseAmount('參萬伍仟陸佰柒拾捌元整'),
        35678,
      );
      // Normal invoice words must NOT be parsed as amounts
      expect(
        OcrKeywordExtractor.parseChineseUppercaseAmount('統一發票 三聯式'),
        isNull,
      );
    });

    test('DateNormalizer enforces ROC 100-199 unprefixed and Gregorian 2000-2099 bounds', () {
      expect(DateNormalizer.normalize('115/03/18'), '2026-03-18');
      expect(DateNormalizer.normalize('150/01/02'), '2061-01-02');
      expect(DateNormalizer.normalize('50/01/02'), isNull);
      expect(DateNormalizer.normalize('2026-12-22'), '2026-12-22');
      expect(DateNormalizer.normalize('1995/01/01'), isNull);
      expect(DateNormalizer.normalize('中華民國 114年08月05日'), '2025-08-05');
    });

    test('InvoiceFieldFormatters enforce invoiceNo hyphen, 8-digit taxId, and comma-free amounts', () {
      const invFmt = InvoiceNoInputFormatter();
      expect(
        invFmt.formatEditUpdate(
          TextEditingValue.empty,
          const TextEditingValue(text: 'ab12345678'),
        ).text,
        'AB-12345678',
      );

      const taxFmt = TaxIdInputFormatter();
      expect(
        taxFmt.formatEditUpdate(
          TextEditingValue.empty,
          const TextEditingValue(text: '2255-5003abc99'),
        ).text,
        '22555003',
      );

      const amtFmt = AmountInputFormatter();
      expect(
        amtFmt.formatEditUpdate(
          TextEditingValue.empty,
          const TextEditingValue(text: 'NT\$ 1,280.00'),
        ).text,
        '1280',
      );
    });
  });
}
