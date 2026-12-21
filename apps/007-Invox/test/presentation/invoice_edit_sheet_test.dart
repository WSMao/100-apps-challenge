import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/presentation/theme/invox_theme.dart';
import 'package:invox/presentation/widgets/invoice_edit_sheet.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  FieldSchema canonicalSchemaWithCategory() {
    return FieldSchema.defaults()
        .toggleField(StandardFieldKeys.sellerName, true)
        .addCustomField(label: '類別');
  }

  Widget buildSheetHarness({
    required InvoiceDocument document,
    required FieldSchema schema,
    List<InvoiceDocument> existingDocuments = const [],
    bool isExistingDocument = false,
    ValueChanged<InvoiceDocument>? onSaved,
    VoidCallback? onCancel,
    DateTime? defaultPickerDate,
  }) {
    return MaterialApp(
      theme: InvoxTheme.light(),
      home: Scaffold(
        body: SizedBox(
          width: 390,
          height: 760,
          child: InvoiceEditSheet(
            title: isExistingDocument ? '編輯發票資料' : '修正辨識資料',
            document: document,
            schema: schema,
            existingDocuments: existingDocuments,
            isExistingDocument: isExistingDocument,
            defaultPickerDate: defaultPickerDate ?? DateTime(2026, 12, 19),
            onSaved: onSaved ?? (_) {},
            onCancel: onCancel ?? () {},
          ),
        ),
      ),
    );
  }

  group('InvoiceEditSheet compact 2-column form (Issue #351)', () {
    testWidgets(
      'renders exact 2-column field order matching wireframe and respects FieldSchema toggles',
      (tester) async {
        final schema = canonicalSchemaWithCategory();
        final categoryKey = schema.fields
            .firstWhere((f) => f.label == '類別')
            .key;

        await tester.pumpWidget(
          buildSheetHarness(
            schema: schema,
            document: InvoiceDocument(
              id: 'inv-1',
              sellerName: '台灣中油股份有限公司',
              date: '2026-12-19',
              invoiceNo: 'AB-12345678',
              sellerTaxId: '53091822',
              total: '1000',
              subtotal: '952',
              tax: '48',
              note: '公務車加油',
              customFields: {categoryKey: '差旅費'},
            ),
          ),
        );
        await tester.pumpAndSettle();

        final sellerNameRect = tester.getRect(
          find.byKey(const Key('edit-field-sellerName')),
        );
        final dateRect = tester.getRect(
          find.byKey(const Key('edit-field-date')),
        );
        final categoryRect = tester.getRect(
          find.byKey(Key('edit-field-$categoryKey')),
        );
        final invoiceNoRect = tester.getRect(
          find.byKey(const Key('edit-field-invoiceNo')),
        );
        final sellerTaxIdRect = tester.getRect(
          find.byKey(const Key('edit-field-sellerTaxId')),
        );
        final totalRect = tester.getRect(
          find.byKey(const Key('edit-field-total')),
        );
        final subtotalRect = tester.getRect(
          find.byKey(const Key('edit-field-subtotal')),
        );
        final taxRect = tester.getRect(
          find.byKey(const Key('edit-field-tax')),
        );
        final noteRect = tester.getRect(
          find.byKey(const Key('edit-field-note')),
        );

        // Row 1 (full width): 賣方名稱
        expect(sellerNameRect.width, greaterThan(dateRect.width * 1.5));

        // Row 2 (2 cols): 日期 | 類別
        expect(dateRect.top, greaterThan(sellerNameRect.top));
        expect((dateRect.top - categoryRect.top).abs(), lessThan(6));
        expect(dateRect.left, lessThan(categoryRect.left));

        // Row 3 (2 cols): 發票號碼 | 賣方統編
        expect(invoiceNoRect.top, greaterThan(dateRect.top));
        expect((invoiceNoRect.top - sellerTaxIdRect.top).abs(), lessThan(6));
        expect(invoiceNoRect.left, lessThan(sellerTaxIdRect.left));

        // Row 4 (3 cols): 未稅金額 | 稅額 | 總計金額
        expect(subtotalRect.top, greaterThan(invoiceNoRect.top));
        expect((subtotalRect.top - taxRect.top).abs(), lessThan(6));
        expect((taxRect.top - totalRect.top).abs(), lessThan(6));
        expect(subtotalRect.left, lessThan(taxRect.left));
        expect(taxRect.left, lessThan(totalRect.left));

        // Row 5 (full width): 備註 (shown immediately because doc has non-empty note)
        expect(noteRect.top, greaterThan(subtotalRect.top));
        expect(noteRect.width, greaterThan(subtotalRect.width * 1.5));

        // Bottom primary button label is 【儲存】
        expect(
          find.descendant(
            of: find.byKey(const Key('edit-form-save-btn')),
            matching: find.text('儲存'),
          ),
          findsOneWidget,
        );

        // Disabled standard fields are NOT rendered
        expect(find.byKey(const Key('edit-field-buyerTaxId')), findsNothing);
        expect(find.byKey(const Key('edit-field-invoiceType')), findsNothing);
      },
    );

    testWidgets(
      'highlights empty fields with soft orange background (#FFF7ED) and border (#FDBA74) and clears on input',
      (tester) async {
        final schema = canonicalSchemaWithCategory();
        await tester.pumpWidget(
          buildSheetHarness(
            schema: schema,
            document: const InvoiceDocument(
              id: 'inv-empty',
              sellerName: '',
              date: '2026-12-19',
              invoiceNo: 'CD-77310924',
              total: '',
            ),
          ),
        );
        await tester.pumpAndSettle();

        TextField sellerField() => tester.widget<TextField>(
          find.byKey(const Key('edit-field-sellerName')),
        );
        TextField totalField() => tester.widget<TextField>(
          find.byKey(const Key('edit-field-total')),
        );
        TextField invoiceNoField() => tester.widget<TextField>(
          find.byKey(const Key('edit-field-invoiceNo')),
        );

        // Required empty field (total) has soft orange fill & border;
        // optional empty field (sellerName) uses standard surface/border
        expect(totalField().decoration?.fillColor, const Color(0xFFFFF7ED));
        final emptyBorder =
            totalField().decoration?.enabledBorder as OutlineInputBorder;
        expect(emptyBorder.borderSide.color, const Color(0xFFFDBA74));
        expect(sellerField().decoration?.fillColor, InvoxTheme.surface);

        // Non-empty required field uses standard surface/border
        expect(invoiceNoField().decoration?.fillColor, InvoxTheme.surface);

        // Typing into total clears orange highlight
        await tester.enterText(find.byKey(const Key('edit-field-total')), '185');
        await tester.pumpAndSettle();
        expect(totalField().decoration?.fillColor, InvoxTheme.surface);

        // Entering text clears the orange highlight
        await tester.enterText(
          find.byKey(const Key('edit-field-sellerName')),
          '大安文具行',
        );
        await tester.pumpAndSettle();

        expect(sellerField().decoration?.fillColor, InvoxTheme.surface);
      },
    );

    testWidgets(
      'tapping 日期 opens scrollable wheel date picker (年/月/日) and formats selected date as YYYY-MM-DD',
      (tester) async {
        InvoiceDocument? savedDoc;
        final schema = canonicalSchemaWithCategory();

        await tester.pumpWidget(
          buildSheetHarness(
            schema: schema,
            document: const InvoiceDocument(
              id: 'inv-date',
              sellerName: '星巴克',
              date: '2026-12-19',
              invoiceNo: 'AB-12345678',
              total: '165',
            ),
            onSaved: (doc) => savedDoc = doc,
          ),
        );
        await tester.pumpAndSettle();

        // Wheel picker is initially hidden
        expect(
          find.byKey(const Key('wheel-date-picker-drawer')),
          findsNothing,
        );

        // Tap 日期 field -> opens wheel date picker
        await tester.tap(find.byKey(const Key('edit-field-date')));
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('wheel-date-picker-drawer')),
          findsOneWidget,
        );
        expect(find.byKey(const Key('wheel-picker-year')), findsOneWidget);
        expect(find.byKey(const Key('wheel-picker-month')), findsOneWidget);
        expect(find.byKey(const Key('wheel-picker-day')), findsOneWidget);

        // Scroll year wheel down 1 item (2026 -> 2025) and day wheel down 2 items (19 -> 17)
        await tester.drag(
          find.byKey(const Key('wheel-picker-year')),
          const Offset(0, 32),
        );
        await tester.pumpAndSettle();

        await tester.drag(
          find.byKey(const Key('wheel-picker-day')),
          const Offset(0, 64),
        );
        await tester.pumpAndSettle();

        // Tap 完成 -> formats YYYY-MM-DD and closes drawer
        await tester.tap(find.byKey(const Key('wheel-date-picker-done-btn')));
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('wheel-date-picker-drawer')),
          findsNothing,
        );
        expect(find.text('2025-12-17'), findsOneWidget);

        // Save form -> returns document with updated YYYY-MM-DD date
        await tester.tap(find.byKey(const Key('edit-form-save-btn')));
        await tester.pumpAndSettle();

        expect(savedDoc?.date, '2025-12-17');
      },
    );

    testWidgets(
      'shows yellow duplicate warning banner, blocks accidental save, and allows explicit 仍要寫入 override',
      (tester) async {
        InvoiceDocument? savedDoc;
        final schema = canonicalSchemaWithCategory();
        final existing = [
          const InvoiceDocument(
            id: 'existing-1',
            invoiceNo: 'AB-12345678',
            date: '2026-12-19',
            sellerName: '台灣中油',
            total: '1000',
          ),
        ];

        await tester.pumpWidget(
          buildSheetHarness(
            schema: schema,
            existingDocuments: existing,
            document: const InvoiceDocument(
              id: 'new-2',
              invoiceNo: 'ab12345678', // matches ignoring hyphen & case
              date: '2026-12-19',
              sellerName: '台灣中油',
              total: '1000',
            ),
            onSaved: (doc) => savedDoc = doc,
          ),
        );
        await tester.pumpAndSettle();

        // Yellow duplicate banner is visible
        expect(
          find.byKey(const Key('edit-duplicate-warning-banner')),
          findsOneWidget,
        );
        expect(find.textContaining('偵測到重複發票號碼'), findsOneWidget);

        // Tapping 【儲存】 directly does NOT silently save — opens confirmation dialog
        await tester.tap(find.byKey(const Key('edit-form-save-btn')));
        await tester.pumpAndSettle();
        expect(savedDoc, isNull);
        expect(
          find.byKey(const Key('duplicate-override-confirm-btn')),
          findsOneWidget,
        );

        // Cancel keeps form open without saving
        await tester.tap(find.byKey(const Key('duplicate-override-cancel-btn')));
        await tester.pumpAndSettle();
        expect(savedDoc, isNull);

        // Tapping 【儲存】 then explicit 【仍要寫入】 saves the document
        await tester.tap(find.byKey(const Key('edit-form-save-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('duplicate-override-confirm-btn')));
        await tester.pumpAndSettle();

        expect(savedDoc, isNotNull);
        expect(savedDoc!.invoiceNo, 'ab12345678');
      },
    );

    testWidgets(
      'does not flag self as duplicate when editing an existing document',
      (tester) async {
        InvoiceDocument? savedDoc;
        final existingDoc = const InvoiceDocument(
          id: 'existing-1',
          invoiceNo: 'AB-12345678',
          date: '2026-12-19',
          sellerName: '台灣中油',
          total: '1000',
          sheetRowIndex: 5,
        );

        await tester.pumpWidget(
          buildSheetHarness(
            schema: canonicalSchemaWithCategory(),
            existingDocuments: [existingDoc],
            isExistingDocument: true,
            document: existingDoc,
            onSaved: (doc) => savedDoc = doc,
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('edit-duplicate-warning-banner')),
          findsNothing,
        );

        await tester.enterText(
          find.byKey(const Key('edit-field-total')),
          '1200',
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('edit-keyboard-done-bottom-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('edit-form-save-btn')));
        await tester.pumpAndSettle();

        expect(savedDoc?.id, 'existing-1');
        expect(savedDoc?.sheetRowIndex, 5);
        expect(savedDoc?.total, '1200');
      },
    );

    testWidgets(
      'displays zoomable invoice photo preview below 備註 and shows keyboard Done button for numeric fields',
      (tester) async {
        final docWithPhoto = InvoiceDocument(
          id: 'doc-photo-1',
          invoiceNo: 'XY-12345678',
          date: '2026-12-20',
          sellerName: '統一超商',
          total: '250',
          imageBytes: Uint8List.fromList([0xFF, 0xD8, 0x01, 0xFF, 0xD9]),
        );

        await tester.pumpWidget(
          buildSheetHarness(
            schema: canonicalSchemaWithCategory(),
            document: docWithPhoto,
            onSaved: (_) {},
          ),
        );
        await tester.pumpAndSettle();

        // Zoomable invoice photo preview renders below 備註 with 歸位 and 展開 icons
        expect(find.byKey(const Key('edit-invoice-photo-preview')), findsOneWidget);
        expect(find.byKey(const Key('edit-invoice-photo-viewer')), findsOneWidget);
        expect(find.byKey(const Key('edit-photo-reset-btn')), findsOneWidget);
        expect(find.byKey(const Key('edit-photo-expand-btn')), findsOneWidget);

        // Empty 備註 starts collapsed with '+' button; tapping '+' reveals the text field
        expect(find.byKey(const Key('edit-field-note')), findsNothing);
        expect(find.byKey(const Key('edit-note-expand-btn')), findsOneWidget);
        await tester.tap(find.byKey(const Key('edit-note-expand-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('edit-field-note')), findsOneWidget);
        // Dismiss keyboard from note focus
        await tester.tap(find.byKey(const Key('edit-keyboard-done-bottom-btn')));
        await tester.pumpAndSettle();

        // Tapping expand icon opens fullscreen photo preview dialog
        await tester.tap(find.byKey(const Key('edit-photo-expand-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('edit-photo-fullscreen-dialog')), findsOneWidget);
        await tester.tap(find.byKey(const Key('edit-photo-fullscreen-close-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('edit-photo-fullscreen-dialog')), findsNothing);

        // Tapping 日期 opens wheel date picker directly below 日期 (above 發票號碼)
        await tester.tap(find.byKey(const Key('edit-field-date')));
        await tester.pumpAndSettle();
        final dateRect = tester.getRect(find.byKey(const Key('edit-field-date')));
        final pickerRect = tester.getRect(
          find.byKey(const Key('wheel-date-picker-drawer')),
        );
        final invoiceNoRect = tester.getRect(
          find.byKey(const Key('edit-field-invoiceNo')),
        );
        expect(pickerRect.top, greaterThanOrEqualTo(dateRect.bottom - 2));
        expect(pickerRect.bottom, lessThanOrEqualTo(invoiceNoRect.top + 2));
        await tester.tap(find.byKey(const Key('wheel-date-picker-done-btn')));
        await tester.pumpAndSettle();

        // Focusing a numeric field shows ONLY 完成 (hides 儲存 until keyboard is dismissed)
        await tester.tap(find.byKey(const Key('edit-field-total')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('edit-keyboard-done-bottom-btn')), findsOneWidget);
        expect(find.byKey(const Key('edit-form-save-btn')), findsNothing);

        // Tapping 完成 unfocuses keyboard and restores 儲存 at the bottom
        await tester.tap(find.byKey(const Key('edit-keyboard-done-bottom-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('edit-keyboard-done-bottom-btn')), findsNothing);
        expect(find.byKey(const Key('edit-form-save-btn')), findsOneWidget);
      },
    );

    testWidgets(
      'auto-calculates 5% pre-tax and tax when enableFivePercentTaxFallback is enabled',
      (tester) async {
        InvoiceDocument? savedDoc;
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: InvoiceEditSheet(
                title: '編輯發票資料',
                schema: canonicalSchemaWithCategory(),
                enableFivePercentTaxFallback: true,
                document: const InvoiceDocument(
                  id: 'doc-tax-1',
                  invoiceNo: 'AB-88888888',
                  date: '2026-12-20',
                  sellerName: '統一超商',
                  total: '2100',
                ),
                onSaved: (doc) => savedDoc = doc,
                onCancel: () {},
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Pre-filled on open when subtotal/tax were empty
        final subField = tester.widget<TextField>(
          find.byKey(const Key('edit-field-subtotal')),
        );
        final taxField = tester.widget<TextField>(
          find.byKey(const Key('edit-field-tax')),
        );
        expect(subField.controller?.text, '2000');
        expect(taxField.controller?.text, '100');

        // Updating total live-recalculates subtotal and tax
        await tester.enterText(
          find.byKey(const Key('edit-field-total')),
          '1050',
        );
        await tester.pumpAndSettle();
        expect(subField.controller?.text, '1000');
        expect(taxField.controller?.text, '50');

        await tester.tap(find.byKey(const Key('edit-keyboard-done-bottom-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('edit-form-save-btn')));
        await tester.pumpAndSettle();

        expect(savedDoc?.subtotal, '1000');
        expect(savedDoc?.tax, '50');
        expect(savedDoc?.total, '1050');
      },
    );
  });
}
