import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/presentation/invox_app.dart';

import 'fakes.dart';

void main() {
  group('Login gate and 3-tab navigation shell', () {
    testWidgets(
      'shows minimalist Google login screen when unauthenticated and enters Work tab after sign-in',
      (tester) async {
        final auth = FakeGoogleAuthClient();
        final store = InMemoryLocalBatchStore();
        final controller = InvoxAppController(
          authClient: auth,
          batchStore: store,
          clock: FixedClock(DateTime(2026, 12, 19)),
        );
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        // Unauthenticated: login gate is displayed, bottom nav is hidden.
        expect(find.text('Invox'), findsOneWidget);
        expect(find.text('使用 Google 帳號登入'), findsOneWidget);
        expect(find.textContaining('drive.file'), findsNothing);
        expect(find.textContaining('由 Invox 建立或您選擇的試算表'), findsOneWidget);
        expect(find.byType(NavigationBar), findsNothing);

        // Tap Google sign-in -> lands on default Work tab with 3 bottom tabs.
        await tester.tap(find.text('使用 Google 帳號登入'));
        await tester.pumpAndSettle();

        expect(auth.signInCalls, 1);
        expect(find.byType(NavigationBar), findsOneWidget);
        expect(find.text('作業'), findsWidgets);
        expect(find.text('歷史批次'), findsOneWidget);
        expect(find.text('設定'), findsOneWidget);
      },
    );

    testWidgets(
      'navigates between 3 bottom tabs and signing out from Settings returns to login screen',
      (tester) async {
        final auth = FakeGoogleAuthClient(
          initialUser: const GoogleUser(
            id: 'user-1',
            email: 'alice@example.com',
            displayName: 'Alice',
          ),
        );
        final controller = InvoxAppController(
          authClient: auth,
          batchStore: InMemoryLocalBatchStore(),
          clock: FixedClock(DateTime(2026, 12, 19)),
        );
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        // Switch to History tab
        await tester.tap(find.text('歷史批次'));
        await tester.pumpAndSettle();
        expect(find.text('歷史作業批次'), findsOneWidget);

        // Switch to Settings tab: clean Google account row without pairing item or extra subtitle
        await tester.tap(find.text('設定'));
        await tester.pumpAndSettle();
        expect(find.text('Google 帳號'), findsOneWidget);
        expect(find.text('配對電腦'), findsNothing);
        expect(find.textContaining('已登入 (drive.file)'), findsNothing);

        // Tap Sign Out -> returns to login gate
        await tester.tap(find.text('登出'));
        await tester.pumpAndSettle();
        expect(auth.signOutCalls, 1);
        expect(find.text('使用 Google 帳號登入'), findsOneWidget);
      },
    );
  });
}
