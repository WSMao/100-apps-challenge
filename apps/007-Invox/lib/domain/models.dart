import 'dart:typed_data';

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

class InvoiceDocument {
  const InvoiceDocument({
    required this.id,
    required this.invoiceNo,
    required this.date,
    required this.sellerName,
    required this.total,
    this.sellerTaxId = '',
    this.synced = false,
    this.imagePath,
    this.imageBytes,
  });

  final String id;
  final String invoiceNo;
  final String date;
  final String sellerName;
  final String sellerTaxId;
  final String total;
  final bool synced;
  final String? imagePath;
  final Uint8List? imageBytes;

  bool get hasLocalImage =>
      (imagePath != null && imagePath!.isNotEmpty) ||
      (imageBytes != null && imageBytes!.isNotEmpty);

  int get numericTotal {
    final digitsOnly = total.replaceAll(RegExp(r'[^0-9-]'), '');
    return int.tryParse(digitsOnly) ?? 0;
  }

  InvoiceDocument copyWith({
    String? invoiceNo,
    String? date,
    String? sellerName,
    String? sellerTaxId,
    String? total,
    bool? synced,
    String? imagePath,
    Uint8List? imageBytes,
    bool clearImage = false,
  }) {
    return InvoiceDocument(
      id: id,
      invoiceNo: invoiceNo ?? this.invoiceNo,
      date: date ?? this.date,
      sellerName: sellerName ?? this.sellerName,
      sellerTaxId: sellerTaxId ?? this.sellerTaxId,
      total: total ?? this.total,
      synced: synced ?? this.synced,
      imagePath: clearImage ? null : (imagePath ?? this.imagePath),
      imageBytes: clearImage ? null : (imageBytes ?? this.imageBytes),
    );
  }

  Map<String, Object?> toJson() => {
        'id': id,
        'invoiceNo': invoiceNo,
        'date': date,
        'sellerName': sellerName,
        'sellerTaxId': sellerTaxId,
        'total': total,
        'synced': synced,
        'imagePath': imagePath,
      };

  factory InvoiceDocument.fromJson(Map<String, Object?> json) {
    return InvoiceDocument(
      id: (json['id'] as String?) ?? '',
      invoiceNo: (json['invoiceNo'] as String?) ?? '',
      date: (json['date'] as String?) ?? '',
      sellerName: (json['sellerName'] as String?) ?? '',
      sellerTaxId: (json['sellerTaxId'] as String?) ?? '',
      total: (json['total'] as String?) ?? '0',
      synced: (json['synced'] as bool?) ?? false,
      imagePath: json['imagePath'] as String?,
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

  int get totalAmount =>
      documents.fold<int>(0, (sum, doc) => sum + doc.numericTotal);

  bool get hasLocalImages => documents.any((doc) => doc.hasLocalImage);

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

  Map<String, Object?> toJson() => {
        'id': id,
        'name': name,
        'createdAt': createdAt.toIso8601String(),
        'isArchived': isArchived,
        'documents': documents.map((d) => d.toJson()).toList(),
      };

  factory Batch.fromJson(Map<String, Object?> json) {
    final rawDocs = (json['documents'] as List<Object?>?) ?? const [];
    return Batch(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      createdAt: DateTime.tryParse((json['createdAt'] as String?) ?? '') ??
          DateTime.fromMillisecondsSinceEpoch(0),
      isArchived: (json['isArchived'] as bool?) ?? false,
      documents: rawDocs
          .whereType<Map<Object?, Object?>>()
          .map((m) => InvoiceDocument.fromJson(m.cast<String, Object?>()))
          .toList(),
    );
  }
}
