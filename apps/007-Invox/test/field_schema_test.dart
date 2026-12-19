import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/field_schema.dart';

void main() {
  group('FieldSchema', () {
    test('provides all 11 standard Taiwan invoice fields with 7 common fields enabled by default', () {
      final schema = FieldSchema.defaults();

      expect(schema.fields.length, 11);
      expect(
        schema.fields.map((f) => f.label).toList(),
        [
          '日期',
          '發票號碼',
          '賣方統編',
          '買方統編',
          '賣方名稱',
          '未稅金額',
          '稅額',
          '總計金額',
          '發票類型',
          '品項摘要',
          '備註',
        ],
      );
      expect(
        schema.enabledHeaders,
        ['日期', '發票號碼', '賣方統編', '未稅金額', '稅額', '總計金額', '備註'],
      );
    });

    test('toggles standard fields on/off and reorders fields preserving enabled order', () {
      var schema = FieldSchema.defaults();

      // Enable 賣方名稱 and disable 備註
      schema = schema.toggleField(StandardFieldKeys.sellerName, true);
      schema = schema.toggleField(StandardFieldKeys.note, false);
      expect(schema.enabledHeaders, contains('賣方名稱'));
      expect(schema.enabledHeaders, isNot(contains('備註')));

      // Move 賣方名稱 (index 4) to index 0
      schema = schema.reorder(4, 0);
      expect(schema.fields.first.key, StandardFieldKeys.sellerName);
      expect(schema.enabledHeaders.first, '賣方名稱');

      // Move index 0 down past index 2 (Flutter ReorderableListView semantics: newIndex = 3 -> lands at 2)
      schema = schema.reorder(0, 3);
      expect(schema.fields[2].key, StandardFieldKeys.sellerName);
    });

    test('supports adding custom manual and fixed-default fields and removing only custom fields', () {
      var schema = FieldSchema.defaults();

      schema = schema.addCustomField(label: '類別', defaultValue: '差旅費');
      schema = schema.addCustomField(label: '專案代號');

      final categoryField = schema.fields.firstWhere((f) => f.label == '類別');
      final projectField = schema.fields.firstWhere((f) => f.label == '專案代號');
      expect(categoryField.isCustom, isTrue);
      expect(categoryField.enabled, isTrue);
      expect(categoryField.defaultValue, '差旅費');
      expect(projectField.isCustom, isTrue);
      expect(projectField.defaultValue, isNull);

      // Blank or duplicate label is ignored
      final beforeCount = schema.fields.length;
      schema = schema.addCustomField(label: '   ');
      schema = schema.addCustomField(label: '類別');
      expect(schema.fields.length, beforeCount);

      // Removing standard field is a no-op; removing custom field succeeds
      schema = schema.removeCustomField(StandardFieldKeys.date);
      expect(schema.fields.any((f) => f.key == StandardFieldKeys.date), isTrue);

      schema = schema.removeCustomField(projectField.key);
      expect(schema.fields.any((f) => f.label == '專案代號'), isFalse);
    });
  });

  group('alignRowToHeaders', () {
    test('writes all enabled headers when target sheet is empty', () {
      final schema = FieldSchema.defaults().addCustomField(
        label: '類別',
        defaultValue: '雜支',
      );

      final result = alignRowToHeaders(
        existingHeaders: const [],
        schema: schema,
        valuesByKey: {
          StandardFieldKeys.date: '2026-12-19',
          StandardFieldKeys.invoiceNo: 'AB-12345678',
          StandardFieldKeys.sellerTaxId: '24536806',
          StandardFieldKeys.total: '185',
        },
      );

      expect(result.headersChanged, isTrue);
      expect(
        result.updatedHeaders,
        ['日期', '發票號碼', '賣方統編', '未稅金額', '稅額', '總計金額', '備註', '類別'],
      );
      expect(
        result.rowValues,
        ['2026-12-19', 'AB-12345678', '24536806', '', '', '185', '', '雜支'],
      );
    });

    test('aligns values by Row 1 header names even after schema reorder and appends new columns on the rightmost', () {
      var schema = FieldSchema.defaults()
          .toggleField(StandardFieldKeys.sellerName, true)
          .addCustomField(label: '類別', defaultValue: '交際費');
      // Reorder so 總計金額 moves before 日期
      final totalIdx = schema.fields.indexWhere(
        (f) => f.key == StandardFieldKeys.total,
      );
      schema = schema.reorder(totalIdx, 0);

      // Existing sheet already has columns in an older order, plus an extra legacy column '經辦人'
      final existingHeaders = ['發票號碼', '日期', '經辦人', '總計金額'];

      final result = alignRowToHeaders(
        existingHeaders: existingHeaders,
        schema: schema,
        valuesByKey: {
          StandardFieldKeys.date: '2026-12-19',
          StandardFieldKeys.invoiceNo: 'CD-87654321',
          StandardFieldKeys.sellerTaxId: '53091822',
          StandardFieldKeys.sellerName: '統一超商',
          StandardFieldKeys.subtotal: '952',
          StandardFieldKeys.tax: '48',
          StandardFieldKeys.total: '1000',
          StandardFieldKeys.note: '咖啡',
        },
      );

      expect(result.headersChanged, isTrue);
      // Existing columns stay in exact original positions; new enabled fields append on the rightmost
      expect(
        result.updatedHeaders,
        [
          '發票號碼',
          '日期',
          '經辦人',
          '總計金額',
          '賣方統編',
          '賣方名稱',
          '未稅金額',
          '稅額',
          '備註',
          '類別',
        ],
      );
      expect(
        result.rowValues,
        [
          'CD-87654321',
          '2026-12-19',
          '',
          '1000',
          '53091822',
          '統一超商',
          '952',
          '48',
          '咖啡',
          '交際費',
        ],
      );
    });

    test('does not mark headersChanged when all enabled fields already exist in Row 1', () {
      final schema = FieldSchema.defaults();
      final existingHeaders = [
        '備註',
        '總計金額',
        '稅額',
        '未稅金額',
        '賣方統編',
        '發票號碼',
        '日期',
      ];

      final result = alignRowToHeaders(
        existingHeaders: existingHeaders,
        schema: schema,
        valuesByKey: {
          StandardFieldKeys.date: '2026-12-19',
          StandardFieldKeys.invoiceNo: 'EF-11223344',
          StandardFieldKeys.total: '500',
        },
      );

      expect(result.headersChanged, isFalse);
      expect(result.updatedHeaders, existingHeaders);
      expect(result.rowValues, ['', '500', '', '', '', 'EF-11223344', '2026-12-19']);
    });
  });
}
