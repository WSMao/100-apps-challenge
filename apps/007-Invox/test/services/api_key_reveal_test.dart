import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/presentation/invox_app.dart';
import 'package:material_ui/material_ui.dart';

import '../fakes.dart';

void main() {
  for (final confirmed in [false, true]) {
    testWidgets('the full API key shows only if identity is confirmed: '
        '$confirmed', (tester) async {
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(
          initialUser: const GoogleUser(
            id: 'u-1',
            email: 'a@b.c',
            displayName: 'A',
          ),
        ),
        batchStore: InMemoryLocalBatchStore(),
        confirmIdentity: () async => confirmed,
      );
      await controller.initialize();
      await tester.pumpWidget(InvoxApp(controller: controller));
      await tester.pumpAndSettle();
      await tester.tap(find.text('設定'));
      await tester.pumpAndSettle();

      final eye = find.byKey(const Key('settings-ai-toggle-visibility-btn'));
      await tester.ensureVisible(eye);
      await tester.tap(eye);
      await tester.pumpAndSettle();

      final field = tester.widget<TextField>(
        find.byKey(const Key('settings-ai-api-key-input')),
      );
      expect(field.obscureText, !confirmed);
    });
  }
}
