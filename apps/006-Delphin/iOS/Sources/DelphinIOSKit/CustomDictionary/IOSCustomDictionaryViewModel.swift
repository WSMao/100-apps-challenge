import Foundation
import Observation
import DelphinCore

/// ViewModel managing full CRUD and search for the user's Custom Dictionary on iOS.
@MainActor
@Observable
public final class IOSCustomDictionaryViewModel {
    public private(set) var entries: [CustomDictionaryItem] = []
    public var searchQuery: String = ""
    public private(set) var isLoading: Bool = false
    public private(set) var errorMessage: String?

    private let repository: CustomDictionaryRepository

    public init(repository: CustomDictionaryRepository) {
        self.repository = repository
    }

    /// Loads entries matching the current `searchQuery` (or all entries if empty).
    public func loadEntries() async {
        isLoading = true
        defer { isLoading = false }
        errorMessage = nil

        do {
            let trimmed = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty {
                entries = try await repository.fetchAll()
            } else {
                entries = try await repository.search(query: trimmed)
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    /// Updates `searchQuery` and refreshes the filtered list.
    public func search(_ query: String) async {
        searchQuery = query
        await loadEntries()
    }

    /// Creates a new Custom Dictionary entry and refreshes the list.
    @discardableResult
    public func addEntry(
        term: String,
        phonetic: String = "",
        definition: String,
        examples: [String] = []
    ) async -> Bool {
        errorMessage = nil
        do {
            _ = try await repository.create(
                term: term,
                phonetic: phonetic,
                definition: definition,
                examples: examples
            )
            await loadEntries()
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }

    /// Updates an existing Custom Dictionary entry and refreshes the list.
    @discardableResult
    public func updateEntry(
        id: UUID,
        term: String,
        phonetic: String = "",
        definition: String,
        examples: [String] = []
    ) async -> Bool {
        errorMessage = nil
        do {
            _ = try await repository.update(
                id: id,
                term: term,
                phonetic: phonetic,
                definition: definition,
                examples: examples
            )
            await loadEntries()
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }

    /// Deletes a Custom Dictionary entry and refreshes the list.
    @discardableResult
    public func deleteEntry(id: UUID) async -> Bool {
        errorMessage = nil
        do {
            try await repository.delete(id: id)
            await loadEntries()
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }
}
