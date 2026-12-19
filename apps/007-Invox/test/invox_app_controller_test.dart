import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/models.dart';

import 'fakes.dart';

void main() {
  group('InvoxAppController integration seam', () {
    test('initialize restores persisted user, active batch, and history', () async {
      final auth = FakeGoogleAuthClient(
        initialUser: const GoogleUser(
          id: 'u1',
          email: 'alice@example.com',
          displayName: 'Alice',
        ),
      );
      final store = InMemoryLocalBatchStore()
        ..activeBatch = Batch(
          id: 'b-active',
          name: '2026-12-19',
          createdAt: DateTime(2026, 12, 19),
        )
        ..history.add(
          Batch(
            id: 'b-old',
            name: '2026-12-12 差旅',
            createdAt: DateTime(2026, 12, 12),
          ),
        );

      final controller = InvoxAppController(
        authClient: auth,
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();

      expect(controller.isSignedIn, isTrue);
      expect(controller.activeBatch?.name, '2026-12-19');
      expect(controller.historyBatches.map((b) => b.name), ['2026-12-12 差旅']);
    });

    test('startBatch falls back to default YYYY-MM-DD name when input is blank', () async {
      final store = InMemoryLocalBatchStore();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );

      await controller.startBatch('   ');

      expect(controller.activeBatch?.name, '2026-12-19');
      expect(store.activeBatch?.name, '2026-12-19');
    });

    test('renameActiveBatch ignores blank input and preserves existing name', () async {
      final store = InMemoryLocalBatchStore();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.startBatch('12月報帳');

      await controller.renameActiveBatch('   ');

      expect(controller.activeBatch?.name, '12月報帳');
      expect(store.activeBatch?.name, '12月報帳');
    });

    test('signOut clears active batch state so re-signing in returns to pre-session screen', () async {
      final store = InMemoryLocalBatchStore();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(
          initialUser: const GoogleUser(
            id: 'u1',
            email: 'alice@example.com',
            displayName: 'Alice',
          ),
        ),
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();
      await controller.startBatch('2026-12-19');

      await controller.signOut();

      expect(controller.isSignedIn, isFalse);
      expect(controller.activeBatch, isNull);
    });
  });
}
