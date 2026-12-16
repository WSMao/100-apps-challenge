import Foundation
import SwiftData

/// SwiftData-backed CRUD and search repository for the user's Custom Dictionary.
@ModelActor
public actor CustomDictionaryRepository {

    /// Creates and persists a new Custom Dictionary entry.
    @discardableResult
    public func create(
        term: String,
        phonetic: String = "",
        definition: String,
        examples: [String] = []
    ) throws -> CustomDictionaryItem {
        let trimmedTerm = term.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedTerm.isEmpty else {
            throw CustomDictionaryError.emptyTerm
        }

        let trimmedDefinition = definition.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedDefinition.isEmpty else {
            throw CustomDictionaryError.emptyDefinition
        }

        let normalized = CustomDictionaryEntry.normalizeTerm(trimmedTerm)
        if try hasEntry(normalizedTerm: normalized, excludingID: nil) {
            throw CustomDictionaryError.duplicateTerm(trimmedTerm)
        }

        let now = Date()
        let entry = CustomDictionaryEntry(
            term: trimmedTerm,
            phonetic: phonetic,
            definition: trimmedDefinition,
            examples: examples,
            createdAt: now,
            updatedAt: now
        )

        modelContext.insert(entry)
        try modelContext.save()
        return CustomDictionaryItem(entry: entry)
    }

    /// Fetches all Custom Dictionary entries sorted by most recently updated first.
    public func fetchAll() throws -> [CustomDictionaryItem] {
        let descriptor = FetchDescriptor<CustomDictionaryEntry>(
            sortBy: [
                SortDescriptor(\.updatedAt, order: .reverse),
                SortDescriptor(\.term, order: .forward)
            ]
        )
        return try modelContext.fetch(descriptor).map(CustomDictionaryItem.init(entry:))
    }

    /// Fetches a single Custom Dictionary entry by its identifier.
    public func fetch(id: UUID) throws -> CustomDictionaryItem? {
        try fetchModel(id: id).map(CustomDictionaryItem.init(entry:))
    }

    /// Searches Custom Dictionary entries case-insensitively across term, definition, and examples.
    public func search(query: String) throws -> [CustomDictionaryItem] {
        let normalizedQuery = CustomDictionaryEntry.normalizeTerm(query)
        let allItems = try fetchAll()
        guard !normalizedQuery.isEmpty else {
            return allItems
        }

        return allItems.filter { item in
            if item.normalizedTerm.contains(normalizedQuery) {
                return true
            }
            if item.definition.localizedCaseInsensitiveContains(normalizedQuery) {
                return true
            }
            return item.examples.contains { example in
                example.localizedCaseInsensitiveContains(normalizedQuery)
            }
        }
    }

    /// Updates an existing Custom Dictionary entry in place.
    @discardableResult
    public func update(
        id: UUID,
        term: String,
        phonetic: String = "",
        definition: String,
        examples: [String] = []
    ) throws -> CustomDictionaryItem {
        guard let entry = try fetchModel(id: id) else {
            throw CustomDictionaryError.entryNotFound(id)
        }

        let trimmedTerm = term.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedTerm.isEmpty else {
            throw CustomDictionaryError.emptyTerm
        }

        let trimmedDefinition = definition.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedDefinition.isEmpty else {
            throw CustomDictionaryError.emptyDefinition
        }

        let normalized = CustomDictionaryEntry.normalizeTerm(trimmedTerm)
        if try hasEntry(normalizedTerm: normalized, excludingID: id) {
            throw CustomDictionaryError.duplicateTerm(trimmedTerm)
        }

        entry.term = trimmedTerm
        entry.normalizedTerm = normalized
        entry.phonetic = phonetic.trimmingCharacters(in: .whitespacesAndNewlines)
        entry.definition = trimmedDefinition
        entry.examples = examples
        entry.updatedAt = Date()

        try modelContext.save()
        return CustomDictionaryItem(entry: entry)
    }

    /// Deletes a Custom Dictionary entry by its identifier.
    public func delete(id: UUID) throws {
        guard let entry = try fetchModel(id: id) else {
            throw CustomDictionaryError.entryNotFound(id)
        }
        modelContext.delete(entry)
        try modelContext.save()
    }

    /// Resolves the first matching entry in candidate priority order (most recently updated wins on CloudKit conflict).
    public func lookupFirstMatch(normalizedTerms: [String]) throws -> CustomDictionaryItem? {
        for key in normalizedTerms where !key.isEmpty {
            let descriptor = FetchDescriptor<CustomDictionaryEntry>(
                predicate: #Predicate<CustomDictionaryEntry> { entry in
                    entry.normalizedTerm == key
                },
                sortBy: [SortDescriptor(\.updatedAt, order: .reverse)]
            )
            if let match = try modelContext.fetch(descriptor).first {
                return CustomDictionaryItem(entry: match)
            }
        }
        return nil
    }

    // MARK: - Private helpers

    private func fetchModel(id: UUID) throws -> CustomDictionaryEntry? {
        let descriptor = FetchDescriptor<CustomDictionaryEntry>(
            predicate: #Predicate<CustomDictionaryEntry> { entry in
                entry.id == id
            }
        )
        return try modelContext.fetch(descriptor).first
    }

    private func hasEntry(normalizedTerm: String, excludingID: UUID?) throws -> Bool {
        let descriptor = FetchDescriptor<CustomDictionaryEntry>(
            predicate: #Predicate<CustomDictionaryEntry> { entry in
                entry.normalizedTerm == normalizedTerm
            }
        )
        let matches = try modelContext.fetch(descriptor)
        if let excludingID {
            return matches.contains { $0.id != excludingID }
        }
        return !matches.isEmpty
    }
}
