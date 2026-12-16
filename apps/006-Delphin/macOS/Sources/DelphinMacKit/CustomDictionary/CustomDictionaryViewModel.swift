import Foundation
import Observation
import DelphinCore

/// ViewModel managing CRUD and search operations for the user's Custom Dictionary.
@MainActor
@Observable
public final class CustomDictionaryViewModel {
    public private(set) var entries: [CustomDictionaryItem] = []
    public var searchQuery: String = ""
    public private(set) var errorMessage: String?

    private let repository: CustomDictionaryRepository

    public init(repository: CustomDictionaryRepository) {
        self.repository = repository
    }

    public func refresh() async {
        do {
            let trimmedQuery = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmedQuery.isEmpty {
                entries = try await repository.fetchAll()
            } else {
                entries = try await repository.search(query: trimmedQuery)
            }
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    @discardableResult
    public func createEntry(
        term: String,
        phonetic: String,
        definition: String,
        examplesText: String
    ) async -> CustomDictionaryItem? {
        do {
            let examples = Self.parseExamples(examplesText)
            let created = try await repository.create(
                term: term,
                phonetic: phonetic,
                definition: definition,
                examples: examples
            )
            errorMessage = nil
            await refresh()
            return created
        } catch {
            errorMessage = error.localizedDescription
            return nil
        }
    }

    @discardableResult
    public func updateEntry(
        id: UUID,
        term: String,
        phonetic: String,
        definition: String,
        examplesText: String
    ) async -> CustomDictionaryItem? {
        do {
            let examples = Self.parseExamples(examplesText)
            let updated = try await repository.update(
                id: id,
                term: term,
                phonetic: phonetic,
                definition: definition,
                examples: examples
            )
            errorMessage = nil
            await refresh()
            return updated
        } catch {
            errorMessage = error.localizedDescription
            return nil
        }
    }

    public func deleteEntry(id: UUID) async {
        do {
            try await repository.delete(id: id)
            errorMessage = nil
            await refresh()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func clearError() {
        errorMessage = nil
    }

    public static func parseExamples(_ rawText: String) -> [String] {
        rawText
            .components(separatedBy: .newlines)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }
}
