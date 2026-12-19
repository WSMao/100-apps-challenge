import 'field_schema.dart';

enum MobileTab { work, history, settings }

class GoogleUser {
  const GoogleUser({
    required this.id,
    required this.email,
    required this.displayName,
  });

  final String id;
  final String email;
  final String displayName;
}

class SpreadsheetTarget {
  const SpreadsheetTarget({
    required this.spreadsheetId,
    required this.spreadsheetTitle,
    required this.sheetTabName,
  });

  final String spreadsheetId;
  final String spreadsheetTitle;
  final String sheetTabName;

  String get spreadsheetUrl =>
      'https://docs.google.com/spreadsheets/d/$spreadsheetId';

  SpreadsheetTarget copyWith({
    String? spreadsheetTitle,
    String? sheetTabName,
  }) {
    return SpreadsheetTarget(
      spreadsheetId: spreadsheetId,
      spreadsheetTitle: spreadsheetTitle ?? this.spreadsheetTitle,
      sheetTabName: sheetTabName ?? this.sheetTabName,
    );
  }
}

class AppPreferences {
  AppPreferences({
    FieldSchema? fieldSchema,
    this.taxReverseEnabled = false,
    this.pdfHeaderEnabled = true,
    this.sheetTarget,
  }) : fieldSchema = fieldSchema ?? FieldSchema.defaults();

  final FieldSchema fieldSchema;
  final bool taxReverseEnabled;
  final bool pdfHeaderEnabled;
  final SpreadsheetTarget? sheetTarget;

  AppPreferences copyWith({
    FieldSchema? fieldSchema,
    bool? taxReverseEnabled,
    bool? pdfHeaderEnabled,
    SpreadsheetTarget? sheetTarget,
    bool clearSheetTarget = false,
  }) {
    return AppPreferences(
      fieldSchema: fieldSchema ?? this.fieldSchema,
      taxReverseEnabled: taxReverseEnabled ?? this.taxReverseEnabled,
      pdfHeaderEnabled: pdfHeaderEnabled ?? this.pdfHeaderEnabled,
      sheetTarget: clearSheetTarget ? null : (sheetTarget ?? this.sheetTarget),
    );
  }
}

class InvoiceDocument {
  const InvoiceDocument({
    required this.id,
    required this.invoiceNo,
    required this.date,
    required this.sellerName,
    required this.total,
    this.sellerTaxId = '',
    this.buyerTaxId = '',
    this.subtotal = '',
    this.tax = '',
    this.invoiceType = '',
    this.itemSummary = '',
    this.note = '',
    this.customFields = const {},
    this.synced = false,
    this.sheetRowIndex,
  });

  final String id;
  final String invoiceNo;
  final String date;
  final String sellerName;
  final String total;
  final String sellerTaxId;
  final String buyerTaxId;
  final String subtotal;
  final String tax;
  final String invoiceType;
  final String itemSummary;
  final String note;
  final Map<String, String> customFields;
  final bool synced;
  final int? sheetRowIndex;

  Map<String, String> toFieldValueMap() {
    return {
      StandardFieldKeys.date: date,
      StandardFieldKeys.invoiceNo: invoiceNo,
      StandardFieldKeys.sellerTaxId: sellerTaxId,
      StandardFieldKeys.buyerTaxId: buyerTaxId,
      StandardFieldKeys.sellerName: sellerName,
      StandardFieldKeys.subtotal: subtotal,
      StandardFieldKeys.tax: tax,
      StandardFieldKeys.total: total,
      StandardFieldKeys.invoiceType: invoiceType,
      StandardFieldKeys.itemSummary: itemSummary,
      StandardFieldKeys.note: note,
      ...customFields,
    };
  }

  InvoiceDocument copyWith({
    String? invoiceNo,
    String? date,
    String? sellerName,
    String? total,
    String? sellerTaxId,
    String? buyerTaxId,
    String? subtotal,
    String? tax,
    String? invoiceType,
    String? itemSummary,
    String? note,
    Map<String, String>? customFields,
    bool? synced,
    int? sheetRowIndex,
    bool clearSheetRowIndex = false,
  }) {
    return InvoiceDocument(
      id: id,
      invoiceNo: invoiceNo ?? this.invoiceNo,
      date: date ?? this.date,
      sellerName: sellerName ?? this.sellerName,
      total: total ?? this.total,
      sellerTaxId: sellerTaxId ?? this.sellerTaxId,
      buyerTaxId: buyerTaxId ?? this.buyerTaxId,
      subtotal: subtotal ?? this.subtotal,
      tax: tax ?? this.tax,
      invoiceType: invoiceType ?? this.invoiceType,
      itemSummary: itemSummary ?? this.itemSummary,
      note: note ?? this.note,
      customFields: customFields ?? this.customFields,
      synced: synced ?? this.synced,
      sheetRowIndex: clearSheetRowIndex
          ? null
          : (sheetRowIndex ?? this.sheetRowIndex),
    );
  }
}

class Batch {
  const Batch({
    required this.id,
    required this.name,
    required this.createdAt,
    this.isArchived = false,
    this.documents = const [],
  });

  final String id;
  final String name;
  final DateTime createdAt;
  final bool isArchived;
  final List<InvoiceDocument> documents;

  Batch copyWith({
    String? name,
    bool? isArchived,
    List<InvoiceDocument>? documents,
  }) {
    return Batch(
      id: id,
      name: name ?? this.name,
      createdAt: createdAt,
      isArchived: isArchived ?? this.isArchived,
      documents: documents ?? this.documents,
    );
  }
}
