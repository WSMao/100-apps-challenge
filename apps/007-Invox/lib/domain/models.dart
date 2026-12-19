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
    this.synced = false,
  });

  final String id;
  final String invoiceNo;
  final String date;
  final String sellerName;
  final String total;
  final bool synced;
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
