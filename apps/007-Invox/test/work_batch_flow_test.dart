import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/presentation/invox_app.dart';

import 'fakes.dart';

void main() {
  InvoxAppController createSignedInController({
    InMemoryLocalBatchStore? store,
  }) {
    return InvoxAppController(
      authClient: FakeGoogleAuthClient(
        initialUser: const GoogleUser(
          id: 'user-1',
          email: 'alice@example.com',
          displayName: 'Alice',
        ),
      ),
      batchStore: store ?? InMemoryLocalBatchStore(),
      clock: FixedClock(DateTime(2026, 12, 19)),
    );
  }

  group('Pre-session and active batch workflow on Work tab', () {
    testWidgets(
      'pre-session screen pre-fills today date without extra label/helper text and transitions to empty active screen',
      (tester) async {
        final store = InMemoryLocalBatchStore();
        final controller = createSignedInController(store: store);
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        // Pre-session UI aligned with invox-wireframe-prototype.html
        expect(find.byKey(const Key('work-pair-icon-btn')), findsOneWidget);
        expect(find.text('建立本次作業批次'), findsOneWidget);
        expect(find.text('批次名稱'), findsNothing);
        expect(find.textContaining('填寫批次名稱後'), findsNothing);

        final nameField = tester.widget<TextField>(
          find.byKey(const Key('pre-batch-name-input')),
        );
        expect(nameField.controller?.text, '2026-12-19');

        // Start session
        await tester.tap(find.text('開始作業'));
        await tester.pumpAndSettle();

        // Active work screen: batch name top-left, 3 icons top-right, empty state, 3-step bottom bar
        expect(find.byKey(const Key('active-batch-name-btn')), findsOneWidget);
        expect(find.text('2026-12-19'), findsOneWidget);
        expect(find.text('已核對 0 / 0 張發票'), findsOneWidget);
        expect(find.byKey(const Key('work-pair-icon-btn')), findsOneWidget);
        expect(find.byKey(const Key('work-sheets-icon-btn')), findsOneWidget);
        expect(find.byKey(const Key('work-share-icon-btn')), findsOneWidget);
        expect(find.text('尚無發票紀錄'), findsOneWidget);
        expect(find.text('掃描發票'), findsOneWidget);
        expect(find.text('開始校對'), findsOneWidget);
        expect(find.text('結束作業'), findsOneWidget);
        expect(store.activeBatch?.name, '2026-12-19');
      },
    );

    testWidgets(
      'tapping top-left batch name enables inline rename and persists updated name',
      (tester) async {
        final store = InMemoryLocalBatchStore();
        final controller = createSignedInController(store: store);
        await controller.initialize();
        await controller.startBatch('2026-12-19');

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('active-batch-name-btn')));
        await tester.pumpAndSettle();

        final renameInput = find.byKey(const Key('inline-batch-rename-input'));
        expect(renameInput, findsOneWidget);

        await tester.enterText(renameInput, '12月差旅報帳');
        await tester.testTextInput.receiveAction(TextInputAction.done);
        await tester.pumpAndSettle();

        expect(find.text('12月差旅報帳'), findsOneWidget);
        expect(store.activeBatch?.name, '12月差旅報帳');
      },
    );

    testWidgets(
      'ending active session confirms, saves batch to History tab, and returns to pre-session screen',
      (tester) async {
        final store = InMemoryLocalBatchStore();
        final controller = createSignedInController(store: store);
        await controller.initialize();
        await controller.startBatch('12月差旅報帳');

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.text('結束作業'));
        await tester.pumpAndSettle();

        expect(find.text('結束本次作業？'), findsOneWidget);
        await tester.tap(find.byKey(const Key('confirm-end-session-btn')));
        await tester.pumpAndSettle();

        // Returned to pre-session screen
        expect(find.text('建立本次作業批次'), findsOneWidget);
        expect(store.activeBatch, isNull);
        expect(store.history.map((b) => b.name), contains('12月差旅報帳'));

        // History tab shows the ended batch
        await tester.tap(find.text('歷史批次'));
        await tester.pumpAndSettle();
        expect(find.text('12月差旅報帳'), findsOneWidget);
      },
    );
  });
}
