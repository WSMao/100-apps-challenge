import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/domain/recognition/duplicate_detector.dart';

void main() {
  group('DuplicateInvoiceDetector', () {
    const detector = DuplicateInvoiceDetector();

    final batch = Batch(
      id: 'batch-1',
      name: '2026-12-19',
      createdAt: DateTime(2026, 12, 19),
      documents: const [
        InvoiceDocument(
          id: 'doc-1',
          invoiceNo: 'AB-12345678',
          date: '2026-12-19',
          sellerName: '統一超商',
          total: '120',
        ),
        InvoiceDocument(
          id: 'doc-2',
          invoiceNo: 'cd87654321',
          date: '2026-12-19',
          sellerName: '全聯福利中心',
          total: '450',
        ),
      ],
    );

    test('detects duplicate invoice numbers ignoring hyphens, spaces, and case', () {
      final matchNoHyphen = detector.checkInBatch(batch, 'AB12345678');
      expect(matchNoHyphen.isDuplicate, isTrue);
      expect(matchNoHyphen.normalizedInvoiceNo, 'AB12345678');
      expect(matchNoHyphen.matchingDocument?.id, 'doc-1');

      final matchLowercase = detector.checkInBatch(batch, '  ab-12345678 ');
      expect(matchLowercase.isDuplicate, isTrue);
      expect(matchLowercase.matchingDocument?.id, 'doc-1');

      final matchAgainstRaw = detector.checkInBatch(batch, 'CD-87654321');
      expect(matchAgainstRaw.isDuplicate, isTrue);
      expect(matchAgainstRaw.matchingDocument?.id, 'doc-2');
    });

    test('returns non-duplicate for distinct or blank invoice numbers', () {
      final distinct = detector.checkInBatch(batch, 'EF-11223344');
      expect(distinct.isDuplicate, isFalse);
      expect(distinct.matchingDocument, isNull);

      final blank = detector.checkInBatch(batch, '   ');
      expect(blank.isDuplicate, isFalse);
      expect(blank.normalizedInvoiceNo, isEmpty);
    });

    test('excludes self when editing an existing document in the same batch', () {
      final editingSelf = detector.checkInBatch(
        batch,
        'ab12345678',
        excludeDocumentId: 'doc-1',
      );
      expect(editingSelf.isDuplicate, isFalse);
      expect(editingSelf.matchingDocument, isNull);

      // Editing doc-1 to collide with doc-2 still warns!
      final collidingOther = detector.checkInBatch(
        batch,
        'CD-87654321',
        excludeDocumentId: 'doc-1',
      );
      expect(collidingOther.isDuplicate, isTrue);
      expect(collidingOther.matchingDocument?.id, 'doc-2');
    });
  });
}
