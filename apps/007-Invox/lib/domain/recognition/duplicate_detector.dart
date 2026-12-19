import '../models.dart';

/// Result of checking a candidate invoice number against an existing [Batch].
class DuplicateCheckResult {
  const DuplicateCheckResult({
    required this.isDuplicate,
    required this.normalizedInvoiceNo,
    this.matchingDocument,
  });

  final bool isDuplicate;
  final String normalizedInvoiceNo;
  final InvoiceDocument? matchingDocument;
}

/// Detects duplicate invoice numbers within the same [Batch], ignoring hyphens
/// (`-`), whitespace, and letter case.
class DuplicateInvoiceDetector {
  const DuplicateInvoiceDetector();

  static final RegExp _separatorPattern = RegExp(r'[-\s]+');

  /// Normalizes an invoice number for comparison (e.g. `ab-12345678` ->
  /// `AB12345678`).
  static String normalizeInvoiceNo(String raw) {
    return raw.trim().replaceAll(_separatorPattern, '').toUpperCase();
  }

  /// Checks whether [candidateInvoiceNo] duplicates any document in [batch].
  ///
  /// Pass [excludeDocumentId] when editing an existing [InvoiceDocument] so
  /// it does not flag itself as a duplicate.
  DuplicateCheckResult checkInBatch(
    Batch batch,
    String candidateInvoiceNo, {
    String? excludeDocumentId,
  }) {
    return checkInDocuments(
      batch.documents,
      candidateInvoiceNo,
      excludeDocumentId: excludeDocumentId,
    );
  }

  /// Checks whether [candidateInvoiceNo] duplicates any document in [documents].
  DuplicateCheckResult checkInDocuments(
    Iterable<InvoiceDocument> documents,
    String candidateInvoiceNo, {
    String? excludeDocumentId,
  }) {
    final normalizedCandidate = normalizeInvoiceNo(candidateInvoiceNo);
    if (normalizedCandidate.isEmpty) {
      return const DuplicateCheckResult(
        isDuplicate: false,
        normalizedInvoiceNo: '',
      );
    }

    for (final doc in documents) {
      if (excludeDocumentId != null && doc.id == excludeDocumentId) {
        continue;
      }
      if (normalizeInvoiceNo(doc.invoiceNo) == normalizedCandidate) {
        return DuplicateCheckResult(
          isDuplicate: true,
          normalizedInvoiceNo: normalizedCandidate,
          matchingDocument: doc,
        );
      }
    }

    return DuplicateCheckResult(
      isDuplicate: false,
      normalizedInvoiceNo: normalizedCandidate,
    );
  }
}
