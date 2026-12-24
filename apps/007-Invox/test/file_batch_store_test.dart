import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/file_batch_store.dart';

void main() {
  persistenceHardeningTests();
  group('FileLocalBatchStore (local persistence & image cleanup)', () {
    late Directory tempDir;

    setUp(() async {
      tempDir = await Directory.systemTemp.createTemp('invox_store_test_');
    });

    tearDown(() async {
      if (await tempDir.exists()) {
        await tempDir.delete(recursive: true);
      }
    });

    test(
      'persists active batch, history batches, and invoice image files across restarts',
      () async {
        final store = FileLocalBatchStore(rootDirectory: tempDir);
        final imageBytes = Uint8List.fromList([137, 80, 78, 71, 1, 2, 3, 4]);
        final batch = Batch(
          id: 'batch-persist-1',
          name: '2026-12-19 差旅',
          createdAt: DateTime(2026, 12, 19, 10, 30),
          documents: [
            InvoiceDocument(
              id: 'doc-1',
              invoiceNo: 'AB-12345678',
              date: '2026-12-19',
              sellerName: '台灣高鐵',
              sellerTaxId: '16446274',
              total: '1490',
              imageBytes: imageBytes,
            ),
          ],
        );

        await store.saveActiveBatch(batch);
        await store.saveHistoryBatch(batch.copyWith(isArchived: true));

        // Create a fresh store instance pointing to the same directory.
        final reloadedStore = FileLocalBatchStore(rootDirectory: tempDir);
        final active = await reloadedStore.loadActiveBatch();
        final history = await reloadedStore.loadHistoryBatches();

        expect(active, isNotNull);
        expect(active!.name, '2026-12-19 差旅');
        expect(active.documents.length, 1);
        expect(active.documents.first.sellerTaxId, '16446274');
        expect(active.documents.first.imagePath, isNotNull);
        expect(await File(active.documents.first.imagePath!).exists(), isTrue);
        expect(
          await File(active.documents.first.imagePath!).readAsBytes(),
          imageBytes,
        );

        expect(history.length, 1);
        expect(history.first.isArchived, isTrue);
        expect(history.first.totalAmount, 1490);
      },
    );

    test(
      'clearBatchImages deletes saved image files on disk while keeping invoice metadata',
      () async {
        final store = FileLocalBatchStore(rootDirectory: tempDir);
        final batch = Batch(
          id: 'batch-clear-1',
          name: '2026-12-10 報帳',
          createdAt: DateTime(2026, 12, 10),
          isArchived: true,
          documents: [
            InvoiceDocument(
              id: 'doc-a',
              invoiceNo: 'XY-99887766',
              date: '2026-12-10',
              sellerName: '統一超商',
              sellerTaxId: '22555003',
              total: '240',
              imageBytes: Uint8List.fromList([1, 2, 3, 4, 5]),
            ),
          ],
        );

        await store.saveHistoryBatch(batch);
        final before = (await store.loadHistoryBatches()).first;
        final savedImagePath = before.documents.first.imagePath!;
        expect(await File(savedImagePath).exists(), isTrue);

        await store.clearBatchImages('batch-clear-1');

        expect(await File(savedImagePath).exists(), isFalse);
        final after = (await store.loadHistoryBatches()).first;
        expect(after.documents.length, 1);
        expect(after.documents.first.invoiceNo, 'XY-99887766');
        expect(after.documents.first.total, '240');
        expect(after.documents.first.imagePath, isNull);
        expect(after.hasLocalImages, isFalse);
      },
    );
  });
}

void persistenceHardeningTests() {
  group('FileLocalBatchStore hardening', () {
    late Directory tempDir;
    setUp(() async {
      tempDir = await Directory.systemTemp.createTemp('invox_store_hard_');
    });
    tearDown(() async {
      if (await tempDir.exists()) await tempDir.delete(recursive: true);
    });

    test('corrupt history JSON is backed up and degrades to empty', () async {
      await File('${tempDir.path}/history_batches.json').writeAsString('{oops');
      final store = FileLocalBatchStore(rootDirectory: tempDir);
      expect(await store.loadHistoryBatches(), isEmpty);
      final backups = tempDir
          .listSync()
          .where((e) => e.path.contains('history_batches.json.corrupt-'));
      expect(backups, isNotEmpty);
    });

    test('concurrent history saves do not overwrite each other', () async {
      final store = FileLocalBatchStore(rootDirectory: tempDir);
      await Future.wait([
        for (var i = 0; i < 8; i++)
          store.saveHistoryBatch(
            Batch(id: 'b$i', name: 'n$i', createdAt: DateTime(2026, 1, 1)),
          ),
      ]);
      expect((await store.loadHistoryBatches()).length, 8);
    });

    test('removing a document deletes its orphan jpg', () async {
      final store = FileLocalBatchStore(rootDirectory: tempDir);
      InvoiceDocument doc(String id) => InvoiceDocument(
            id: id,
            invoiceNo: id,
            date: '2026-01-01',
            sellerName: 's',
            total: '1',
            imageBytes: Uint8List.fromList([1, 2, 3]),
          );
      await store.saveActiveBatch(
        Batch(
          id: 'b',
          name: 'n',
          createdAt: DateTime(2026),
          documents: [doc('d1'), doc('d2')],
        ),
      );
      await store.saveActiveBatch(
        Batch(id: 'b', name: 'n', createdAt: DateTime(2026), documents: [doc('d1')]),
      );
      expect(File('${tempDir.path}/images/b/d1.jpg').existsSync(), isTrue);
      expect(File('${tempDir.path}/images/b/d2.jpg').existsSync(), isFalse);
    });
  });
}
