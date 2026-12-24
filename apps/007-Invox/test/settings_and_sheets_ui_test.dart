import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/application/pending_sync_queue.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/domain/ports.dart';
import 'package:invox/presentation/invox_app.dart';
import 'package:invox/services/google_sheets_client.dart';
import 'package:material_ui/material_ui.dart';

import 'fakes.dart';
import 'pending_sync_queue_test.dart';

class _TestUrlLauncher implements ExternalUrlLauncher {
  final List<Uri> launched = [];

  @override
  Future<bool> launchExternalUrl(Uri uri) async {
    launched.add(uri);
    return true;
  }
}

void main() {
  InvoxAppController createController({
    ToggleableSheetsTransport? transport,
    _TestUrlLauncher? urlLauncher,
  }) {
    final t = transport ?? ToggleableSheetsTransport();
    final sheets = GoogleSheetsService(
      transport: t,
      accessTokenProvider: () async => 'test-token',
    );
    return InvoxAppController(
      authClient: FakeGoogleAuthClient(
        initialUser: const GoogleUser(
          id: 'u-1',
          email: 'alice@example.com',
          displayName: 'Alice',
        ),
      ),
      batchStore: InMemoryLocalBatchStore(),
      settingsStore: InMemorySettingsStore(),
      sheetsService: sheets,
      pendingSyncQueue: PendingSyncQueue(
        sheetsService: sheets,
        store: InMemoryPendingSyncStore(),
        clock: FixedClock(DateTime(2026, 12, 19)),
      ),
      urlLauncher: urlLauncher ?? _TestUrlLauncher(),
      clock: FixedClock(DateTime(2026, 12, 19)),
    );
  }

  group('Settings tab UI (aligned with invox-wireframe-prototype.html)', () {
    testWidgets(
      'displays minimalist Settings layout without pairing item or extra Google account subtitle, and toggles 5% reverse & PDF header',
      (tester) async {
        final controller = createController();
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.text('設定'));
        await tester.pumpAndSettle();

        // Strictly matches wireframe: Google 帳號 (no subtitle), 欄位範本, 5% 反推, PDF 頁眉開關, NO 配對電腦
        expect(find.text('Google 帳號'), findsOneWidget);
        expect(find.text('登出'), findsOneWidget);
        expect(find.text('配對電腦'), findsNothing);
        expect(find.textContaining('已登入'), findsNothing);

        expect(find.text('欄位範本'), findsOneWidget);
        expect(find.text('已啟用 7 個欄位'), findsOneWidget);

        expect(find.text('5% 反推'), findsOneWidget);
        expect(find.text('無未稅／稅額時自動計算'), findsOneWidget);
        expect(find.text('PDF 頁眉'), findsOneWidget);
        expect(find.text('已開啟 · 已啟用 4 個欄位'), findsOneWidget);

        // Default checkbox value: 5% reverse = false
        final taxCheckbox = tester.widget<Checkbox>(
          find.byKey(const Key('settings-tax-reverse-checkbox')),
        );
        expect(taxCheckbox.value, isFalse);
        expect(controller.pdfHeaderEnabled, isTrue);

        // Toggle 5% reverse
        await tester.tap(find.byKey(const Key('settings-tax-reverse-checkbox')));
        await tester.pumpAndSettle();
        expect(controller.taxReverseEnabled, isTrue);

        // Open PDF 頁眉 settings dialog -> shows PDF 頁眉開關, 欄位名稱 & 啟用 (no 必要欄位, no 新增自訂欄位)
        await tester.tap(find.byKey(const Key('settings-pdf-header-entry')));
        await tester.pumpAndSettle();
        expect(find.text('PDF 頁眉開關'), findsOneWidget);
        expect(find.text('欄位名稱'), findsOneWidget);
        expect(find.text('啟用'), findsOneWidget);
        expect(find.text('必要欄位'), findsNothing);
        expect(find.text('新增'), findsNothing);

        // Reorder and toggle fields in PDF header dialog
        await tester.tap(
          find.byKey(const Key('pdf-header-field-checkbox-sellerTaxId')),
        );
        await tester.pumpAndSettle();
        expect(controller.pdfHeaderEnabledKeys, ['date', 'invoiceNo', 'total']);

        // Toggle PDF header switch off
        await tester.tap(find.byKey(const Key('settings-pdf-header-checkbox')));
        await tester.pumpAndSettle();
        expect(controller.pdfHeaderEnabled, isFalse);

        await tester.tap(
          find.byKey(const Key('pdf-header-settings-close-btn')),
        );
        await tester.pumpAndSettle();
        expect(find.text('已關閉'), findsOneWidget);
      },
    );

    testWidgets(
      'Field Schema editor toggles standard fields and adds custom field with default value',
      (tester) async {
        final controller = createController();
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.text('設定'));
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('settings-edit-schema-btn')));
        await tester.pumpAndSettle();

        expect(find.text('欄位範本設定'), findsOneWidget);
        expect(find.byKey(const Key('field-schema-header-row')), findsOneWidget);
        expect(find.text('欄位名稱'), findsOneWidget);
        expect(find.text('必要欄位'), findsOneWidget);
        expect(find.text('啟用'), findsOneWidget);

        // Enable 賣方名稱 and mark it required
        final sellerNameCheckbox = find.byKey(
          const Key('field-checkbox-${StandardFieldKeys.sellerName}'),
        );
        await tester.scrollUntilVisible(
          sellerNameCheckbox,
          60,
          scrollable: find.byType(Scrollable).last,
        );
        await tester.tap(sellerNameCheckbox);
        await tester.pumpAndSettle();

        final sellerRequiredCheckbox = find.byKey(
          const Key('field-required-checkbox-${StandardFieldKeys.sellerName}'),
        );
        await tester.tap(sellerRequiredCheckbox);
        await tester.pumpAndSettle();
        expect(
          controller.fieldSchema.fields
              .firstWhere((f) => f.key == StandardFieldKeys.sellerName)
              .required,
          isTrue,
        );

        // Add custom field 類別 with default value 差旅費
        await tester.enterText(
          find.byKey(const Key('custom-field-label-input')),
          '類別',
        );
        await tester.enterText(
          find.byKey(const Key('custom-field-default-input')),
          '差旅費',
        );
        await tester.tap(find.byKey(const Key('add-custom-field-btn')));
        await tester.pumpAndSettle();

        // Close editor via top-right ✕
        await tester.tap(find.byIcon(Icons.close));
        await tester.pumpAndSettle();

        // 7 default + 賣方名稱 + 類別 = 9 enabled fields
        expect(find.text('已啟用 9 個欄位'), findsOneWidget);
        expect(controller.fieldSchema.enabledHeaders, contains('賣方名稱'));
        expect(controller.fieldSchema.enabledHeaders, contains('類別'));
      },
    );
  });

  group('Work tab Google Sheets icon & Pending Sync Queue UI', () {
    testWidgets(
      'creates spreadsheet, opens target sheet URL, and retries pending sync items from Work tab Sheets sheet',
      (tester) async {
        final transport = ToggleableSheetsTransport();
        final urlLauncher = _TestUrlLauncher();
        final controller = createController(
          transport: transport,
          urlLauncher: urlLauncher,
        );
        await controller.initialize();
        await controller.startBatch('2026-12-19');

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        // Tap top-right Google Sheets icon -> create new Invox spreadsheet
        await tester.tap(find.byKey(const Key('work-sheets-icon-btn')));
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('create-invox-sheet-btn')));
        await tester.pumpAndSettle();

        // Filename input is pre-filled with the active batch name
        final titleField = tester.widget<TextField>(
          find.byKey(const Key('create-sheet-name-input')),
        );
        expect(titleField.controller?.text, '2026-12-19');

        await tester.tap(find.byKey(const Key('confirm-create-sheet-btn')));
        await tester.pumpAndSettle();

        expect(controller.sheetTarget, isNotNull);
        expect(controller.sheetTarget!.spreadsheetTitle, '2026-12-19');
        // Dialog auto-closes upon linking completion
        expect(
          find.byKey(const Key('google-sheets-manager-dialog')),
          findsNothing,
        );

        // Re-open Sheets modal to verify linked card & open target spreadsheet
        await tester.tap(find.byKey(const Key('work-sheets-icon-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('open-target-sheet-btn')), findsOneWidget);

        // Open target spreadsheet
        await tester.tap(find.byKey(const Key('open-target-sheet-btn')));
        await tester.pumpAndSettle();
        expect(urlLauncher.launched.length, 1);
        expect(
          urlLauncher.launched.single.toString(),
          contains('https://docs.google.com/spreadsheets/d/'),
        );

        // Close sheet modal
        Navigator.of(tester.element(find.text('Google Sheets 試算表'))).pop();
        await tester.pumpAndSettle();

        // Simulate offline document save -> shows 待同步 in list and retry button in Sheets modal
        transport.offline = true;
        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'inv-offline-ui',
            invoiceNo: 'XY-12345678',
            date: '2026-12-19',
            sellerName: '統一超商',
            total: '185',
            verified: true,
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('待同步'), findsOneWidget);

        // Recover connectivity and tap manual retry in Google Sheets modal
        transport.offline = false;
        await tester.tap(find.byKey(const Key('work-sheets-icon-btn')));
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('retry-pending-sync-btn')), findsOneWidget);
        await tester.tap(find.byKey(const Key('retry-pending-sync-btn')));
        await tester.pumpAndSettle();

        expect(controller.pendingSyncCount, 0);
        Navigator.of(tester.element(find.text('Google Sheets 試算表'))).pop();
        await tester.pumpAndSettle();
        expect(find.text('待同步'), findsNothing);
        expect(find.text('已同步'), findsNothing);
      },
    );
  });
}
