import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/recognition/date_normalizer.dart';
import 'package:invox/domain/recognition/taiwan_qr_parser.dart';

void main() {
  group('DateNormalizer', () {
    test('normalizes 7-digit compact ROC date to Gregorian YYYY-MM-DD', () {
      expect(DateNormalizer.normalizeRocCompact('1150318'), '2026-03-18');
      expect(DateNormalizer.normalizeRocCompact('0990105'), '2010-01-05');
      expect(DateNormalizer.normalizeRocCompact('1130229'), '2024-02-29'); // leap year
    });

    test('rejects invalid calendar dates', () {
      expect(DateNormalizer.normalizeRocCompact('1150229'), isNull); // 2026 not leap year
      expect(DateNormalizer.normalizeRocCompact('1151301'), isNull);
      expect(DateNormalizer.normalizeRocCompact('1150010'), isNull);
      expect(DateNormalizer.normalizeRocCompact('1150431'), isNull);
      expect(DateNormalizer.normalizeRocCompact('short'), isNull);
    });

    test('normalizes ROC and Gregorian text dates with separators or CJK', () {
      expect(DateNormalizer.normalize('115年03月18日'), '2026-03-18');
      expect(DateNormalizer.normalize('民國115年3月8日'), '2026-03-08');
      expect(DateNormalizer.normalize('中華民國 115/03/18'), '2026-03-18');
      expect(DateNormalizer.normalize('115-03-18'), '2026-03-18');
      expect(DateNormalizer.normalize('115.3.8'), '2026-03-08');
      expect(DateNormalizer.normalize('2026/03/18'), '2026-03-18');
      expect(DateNormalizer.normalize('2026-3-8'), '2026-03-08');
      expect(DateNormalizer.normalize('2026.12.19'), '2026-12-19');
      expect(DateNormalizer.normalize('2026年12月19日'), '2026-12-19');
    });
  });

  group('TaiwanQrParser', () {
    const parser = TaiwanQrParser();

    // Helper to build a valid 77-char Taiwan e-invoice Left QR header.
    String buildLeftHeader({
      String invoiceNo = 'AB12345678',
      String rocDate = '1150318',
      String randomCode = '4821',
      int salesAmount = 1000,
      int totalAmount = 1050,
      String buyerTaxId = '24536806',
      String sellerTaxId = '53123456',
      String aesCode = 'ABCDEFGHIJKLMNOPQRSTUVWX',
    }) {
      final salesHex = salesAmount.toRadixString(16).padLeft(8, '0');
      final totalHex = totalAmount.toRadixString(16).padLeft(8, '0');
      return '$invoiceNo$rocDate$randomCode$salesHex$totalHex$buyerTaxId$sellerTaxId$aesCode';
    }

    test('parses left QR core fields for B2B e-invoice with pre-tax and buyer tax ID', () {
      final leftQr =
          '${buildLeftHeader()}:**********:2:2:1:拿鐵咖啡:1:120:總匯三明治:2:930';

      final result = parser.parse(qrPayloads: [leftQr]);

      expect(result, isNotNull);
      expect(result!.invoiceNo, 'AB-12345678');
      expect(result.date, '2026-03-18');
      expect(result.randomCode, '4821');
      expect(result.preTaxAmount, 1000);
      expect(result.taxAmount, 50);
      expect(result.totalAmount, 1050);
      expect(result.buyerTaxId, '24536806');
      expect(result.sellerTaxId, '53123456');
      expect(result.invoiceType, '電子發票');
      expect(result.items, hasLength(2));
      expect(result.items[0].name, '拿鐵咖啡');
      expect(result.items[0].quantity, 1);
      expect(result.items[0].unitPrice, 120);
      expect(result.items[1].name, '總匯三明治');
      expect(result.itemsSummary, '拿鐵咖啡、總匯三明治');
    });

    test('treats 00000000 salesAmount and buyerTaxId as null/blank for B2C e-invoice', () {
      final leftQr = buildLeftHeader(
        invoiceNo: 'CD87654321',
        rocDate: '1151219',
        salesAmount: 0,
        totalAmount: 250,
        buyerTaxId: '00000000',
        sellerTaxId: '22555003',
      );

      final result = parser.parse(qrPayloads: [leftQr]);

      expect(result, isNotNull);
      expect(result!.invoiceNo, 'CD-87654321');
      expect(result.date, '2026-12-19');
      expect(result.preTaxAmount, isNull);
      expect(result.taxAmount, isNull);
      expect(result.totalAmount, 250);
      expect(result.buyerTaxId, isNull);
      expect(result.sellerTaxId, '22555003');
    });

    test('concatenates right QR item continuation regardless of QR payload order', () {
      final leftQr =
          '${buildLeftHeader(salesAmount: 0, totalAmount: 380, buyerTaxId: '00000000')}:**********:1:3:1:美式咖啡:1:80';
      final rightQr = '**起司蛋糕:1:150:礦泉水:3:50';

      // Intentionally pass right QR before left QR as live camera scanners often do.
      final result = parser.parse(qrPayloads: [rightQr, leftQr]);

      expect(result, isNotNull);
      expect(result!.items, hasLength(3));
      expect(result.items.map((i) => i.name).toList(), [
        '美式咖啡',
        '起司蛋糕',
        '礦泉水',
      ]);
      expect(result.items[2].quantity, 3);
      expect(result.items[2].unitPrice, 50);
    });

    test('supports Base64-encoded item names when encoding flag is 2', () {
      final encodedItem = base64Encode(utf8.encode('影印紙A4'));
      final leftQr =
          '${buildLeftHeader(salesAmount: 0, totalAmount: 500, buyerTaxId: '00000000')}:**********:1:1:2:$encodedItem:2:250';

      final result = parser.parse(qrPayloads: [leftQr]);

      expect(result, isNotNull);
      expect(result!.items, hasLength(1));
      expect(result.items.first.name, '影印紙A4');
      expect(result.items.first.quantity, 2);
      expect(result.items.first.unitPrice, 250);
    });

    test('handles Big5 raw bytes safely without crashing and preserves core fields', () {
      final headerBytes = ascii.encode(
        '${buildLeftHeader(salesAmount: 0, totalAmount: 180, buyerTaxId: '00000000')}:**********:1:1:0:',
      );
      // Big5 bytes for "咖啡" (0xA9 0x40 is not 咖啡; 0xA9 0x40=咖? Actually 咖=0xA9 0x40 in Big5? No, let's test arbitrary valid Big5 non-UTF8 bytes e.g. 0xA4 0x40 = "一", 0xA4 0x48 = "人" + unknown Big5 bytes 0xB3 0x71)
      final big5ItemBytes = <int>[0xA4, 0x40, 0xA4, 0x48, 0xB3, 0x71];
      final tailBytes = ascii.encode(':2:90');
      final rawBytes = <int>[...headerBytes, ...big5ItemBytes, ...tailBytes];

      final result = parser.parse(qrRawBytes: [rawBytes]);

      expect(result, isNotNull);
      expect(result!.invoiceNo, 'AB-12345678');
      expect(result.date, '2026-03-18');
      expect(result.totalAmount, 180);
      expect(result.items, hasLength(1));
      expect(result.items.first.quantity, 2);
      expect(result.items.first.unitPrice, 90);
      expect(result.items.first.name, isNotEmpty);
    });

    test('gracefully degrades and returns null on invalid, truncated, or non-Taiwan QR', () {
      expect(parser.parse(qrPayloads: ['https://example.com/invoice/123']), isNull);
      expect(parser.parse(qrPayloads: ['**only-right-qr:1:100']), isNull);
      expect(parser.parse(qrPayloads: ['AB123456781150318']), isNull); // too short
      expect(
        parser.parse(
          qrPayloads: [
            buildLeftHeader(rocDate: '1150230'), // invalid date
          ],
        ),
        isNull,
      );
      expect(
        parser.parse(
          qrPayloads: [
            '12123456781150318482100000000000000640000000053123456ABCDEFGHIJKLMNOPQRSTUVWX',
          ],
        ),
        isNull, // invoiceNo does not start with 2 letters
      );
      expect(
        parser.parse(
          qrPayloads: [
            'AB1234567811503184821ZZZZZZZZ000000640000000053123456ABCDEFGHIJKLMNOPQRSTUVWX',
          ],
        ),
        isNull, // invalid hex salesAmount
      );
    });
  });
}
