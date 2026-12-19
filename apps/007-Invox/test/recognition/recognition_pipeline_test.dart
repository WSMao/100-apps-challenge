import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/recognition/recognition_models.dart';
import 'package:invox/domain/recognition/recognition_pipeline.dart';

class _FakeExternalProvider implements RecognitionProvider {
  _FakeExternalProvider(this.response);

  final RecognizedInvoice? response;
  int callCount = 0;

  @override
  String get id => 'fake-byok-ai';

  @override
  Future<RecognizedInvoice?> recognize(RecognitionInput input) async {
    callCount++;
    return response;
  }
}

void main() {
  group('RecognitionPipeline (ADR-0002)', () {
    const pipeline = RecognitionPipeline();

    const validB2cLeftQr =
        'AB1234567811503184821000000000000041a0000000022555003ABCDEFGHIJKLMNOPQRSTUVWX'
        ':**********:1:1:1:美式咖啡:1:1050';

    const sellerBox = NormalizedBoundingBox(
      left: 0.1,
      top: 0.05,
      width: 0.8,
      height: 0.06,
    );

    const ocrBlocks = [
      OcrTextBlock(text: '星巴克股份有限公司', boundingBox: sellerBox),
      OcrTextBlock(
        text: 'ZZ-99999999',
        boundingBox: NormalizedBoundingBox(left: 0.1, top: 0.2, width: 0.5, height: 0.05),
      ),
      OcrTextBlock(
        text: r'總計 $999',
        boundingBox: NormalizedBoundingBox(left: 0.1, top: 0.5, width: 0.5, height: 0.05),
      ),
    ];

    test('prioritizes dual QR over OCR and supplements missing sellerName from OCR', () async {
      final result = await pipeline.recognize(
        const RecognitionInput(
          qrPayloads: [validB2cLeftQr],
          ocrBlocks: ocrBlocks,
        ),
      );

      expect(result.source, RecognitionSource.qrWithOcr);
      // Core fields come from QR (not conflicting OCR values)
      expect(result.invoiceNo, 'AB-12345678');
      expect(result.date, '2026-03-18');
      expect(result.totalAmount, 1050);
      expect(result.sellerTaxId, '22555003');
      // Seller name supplemented from OCR along with its bounding box
      expect(result.sellerName, '星巴克股份有限公司');
      expect(result.fieldBoxes[InvoiceFieldKey.sellerName], sellerBox);
      // 5% tax fallback defaults to OFF -> preTax & tax remain null
      expect(result.preTaxAmount, isNull);
      expect(result.taxAmount, isNull);
      expect(result.isTaxReverseCalculated, isFalse);
    });

    test('falls back to OCR keyword extractor when QR payload is missing or invalid', () async {
      final result = await pipeline.recognize(
        const RecognitionInput(
          qrPayloads: ['https://not-an-invoice.example.com'],
          ocrBlocks: ocrBlocks,
        ),
      );

      expect(result.source, RecognitionSource.ocr);
      expect(result.invoiceNo, 'ZZ-99999999');
      expect(result.sellerName, '星巴克股份有限公司');
      expect(result.totalAmount, 999);
    });

    test('respects qrOnly and ocrOnly modes', () async {
      final qrOnlyResult = await pipeline.recognize(
        const RecognitionInput(
          qrPayloads: ['invalid-qr'],
          ocrBlocks: ocrBlocks,
          mode: RecognitionMode.qrOnly,
        ),
      );
      expect(qrOnlyResult.source, RecognitionSource.none);
      expect(qrOnlyResult.hasAnyField, isFalse);

      final ocrOnlyResult = await pipeline.recognize(
        const RecognitionInput(
          qrPayloads: [validB2cLeftQr],
          ocrBlocks: ocrBlocks,
          mode: RecognitionMode.ocrOnly,
        ),
      );
      expect(ocrOnlyResult.source, RecognitionSource.ocr);
      expect(ocrOnlyResult.invoiceNo, 'ZZ-99999999');
    });

    test('calculates rounded 5% reverse pre-tax and tax only when switch is enabled', () async {
      // Case 1: total = 1050 -> preTax = 1000, tax = 50
      final exact = await pipeline.recognize(
        const RecognitionInput(
          qrPayloads: [validB2cLeftQr],
          enableFivePercentTaxFallback: true,
        ),
      );
      expect(exact.preTaxAmount, 1000);
      expect(exact.taxAmount, 50);
      expect(exact.totalAmount, 1050);
      expect(exact.isTaxReverseCalculated, isTrue);

      // Case 2: total = 1000 -> round(1000 / 1.05) = 952, tax = 48
      final rounded = await pipeline.recognize(
        const RecognitionInput(
          ocrBlocks: [
            OcrTextBlock(
              text: r'總計 $1,000',
              boundingBox: NormalizedBoundingBox(left: 0.1, top: 0.5, width: 0.5, height: 0.05),
            ),
          ],
          enableFivePercentTaxFallback: true,
        ),
      );
      expect(rounded.preTaxAmount, 952);
      expect(rounded.taxAmount, 48);
      expect(rounded.preTaxAmount! + rounded.taxAmount!, rounded.totalAmount);
      expect(rounded.isTaxReverseCalculated, isTrue);
    });

    test('does not overwrite explicitly extracted pre-tax and tax when 5% switch is enabled', () async {
      final result = await pipeline.recognize(
        const RecognitionInput(
          ocrBlocks: [
            OcrTextBlock(
              text: '銷售額 200',
              boundingBox: NormalizedBoundingBox(left: 0.1, top: 0.4, width: 0.5, height: 0.05),
            ),
            OcrTextBlock(
              text: '營業稅 0',
              boundingBox: NormalizedBoundingBox(left: 0.1, top: 0.46, width: 0.5, height: 0.05),
            ),
            OcrTextBlock(
              text: '總計 200',
              boundingBox: NormalizedBoundingBox(left: 0.1, top: 0.52, width: 0.5, height: 0.05),
            ),
          ],
          enableFivePercentTaxFallback: true,
        ),
      );

      expect(result.preTaxAmount, 200);
      expect(result.taxAmount, 0);
      expect(result.totalAmount, 200);
      expect(result.isTaxReverseCalculated, isFalse);
    });

    test('invokes optional Phase 2 fallback RecognitionProvider only when on-device yields no fields', () async {
      final fallback = _FakeExternalProvider(
        const RecognizedInvoice(
          invoiceNo: 'XY-11112222',
          totalAmount: 500,
          source: RecognitionSource.external,
        ),
      );
      final extensiblePipeline = RecognitionPipeline(
        fallbackProviders: [fallback],
      );

      // When on-device succeeds, fallback is NOT invoked.
      final onDeviceResult = await extensiblePipeline.recognize(
        const RecognitionInput(qrPayloads: [validB2cLeftQr]),
      );
      expect(onDeviceResult.invoiceNo, 'AB-12345678');
      expect(fallback.callCount, 0);

      // When on-device finds nothing, fallback IS invoked.
      final fallbackResult = await extensiblePipeline.recognize(
        const RecognitionInput(
          qrPayloads: ['invalid'],
          ocrBlocks: [],
        ),
      );
      expect(fallback.callCount, 1);
      expect(fallbackResult.source, RecognitionSource.external);
      expect(fallbackResult.invoiceNo, 'XY-11112222');
      expect(fallbackResult.totalAmount, 500);
    });
  });
}
