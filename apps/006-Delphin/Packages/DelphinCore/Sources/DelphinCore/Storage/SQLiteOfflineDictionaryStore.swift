import Foundation
import SQLite3

public enum OfflineDictionaryError: Error, Sendable, Equatable {
    case bundledDatabaseNotFound
    case unableToOpenDatabase(path: String, message: String)
    case queryFailed(message: String)
}

/// Read-only SQLite store backed by the bundled Traditional Chinese + KK phonetics dictionary.
public final class SQLiteOfflineDictionaryStore: OfflineDictionaryStoring, @unchecked Sendable {
    private var db: OpaquePointer?
    private let lock = NSLock()
    private let decoder = JSONDecoder()

    public init(databaseURL: URL) throws {
        var pointer: OpaquePointer?
        let flags = SQLITE_OPEN_READONLY | SQLITE_OPEN_FULLMUTEX
        let result = sqlite3_open_v2(databaseURL.path, &pointer, flags, nil)
        guard result == SQLITE_OK, let openedDB = pointer else {
            let message = pointer.flatMap { sqlite3_errmsg($0) }.map { String(cString: $0) } ?? "Unknown SQLite error"
            if let pointer {
                sqlite3_close(pointer)
            }
            throw OfflineDictionaryError.unableToOpenDatabase(path: databaseURL.path, message: message)
        }
        self.db = openedDB
    }

    deinit {
        lock.lock()
        defer { lock.unlock() }
        if let db {
            sqlite3_close(db)
            self.db = nil
        }
    }

    public static func bundled() throws -> SQLiteOfflineDictionaryStore {
        guard let url = Bundle.module.url(forResource: "delphin_offline_dict", withExtension: "sqlite") else {
            throw OfflineDictionaryError.bundledDatabaseNotFound
        }
        return try SQLiteOfflineDictionaryStore(databaseURL: url)
    }

    public func lookup(word: String) throws -> DictionaryEntry? {
        let normalized = word.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalized.isEmpty else { return nil }

        lock.lock()
        defer { lock.unlock() }

        guard let db else { return nil }

        let sql = """
        SELECT word, lemma, kk_phonetic, definitions_json, examples_json
        FROM entries
        WHERE word = ?
        LIMIT 1;
        """

        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else {
            throw OfflineDictionaryError.queryFailed(message: currentErrorMessage(db: db))
        }
        defer { sqlite3_finalize(statement) }

        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        sqlite3_bind_text(statement, 1, normalized, -1, transient)

        let stepResult = sqlite3_step(statement)
        if stepResult == SQLITE_DONE {
            return nil
        }
        guard stepResult == SQLITE_ROW else {
            throw OfflineDictionaryError.queryFailed(message: currentErrorMessage(db: db))
        }

        let headword = columnText(statement, index: 0) ?? normalized
        let lemma = columnText(statement, index: 1) ?? headword
        let kkPhonetic = columnText(statement, index: 2)
        let definitionsJSON = columnText(statement, index: 3) ?? "[]"
        let examplesJSON = columnText(statement, index: 4) ?? "[]"

        let definitions = (try? decoder.decode([DictionaryDefinition].self, from: Data(definitionsJSON.utf8))) ?? []
        let examples = (try? decoder.decode([BilingualExample].self, from: Data(examplesJSON.utf8))) ?? []

        return DictionaryEntry(
            word: headword,
            lemma: lemma,
            kkPhonetic: kkPhonetic,
            definitions: definitions,
            examples: examples,
            audioURL: nil,
            source: .offline
        )
    }

    public func candidateWords(lengthIn range: ClosedRange<Int>) throws -> [String] {
        lock.lock()
        defer { lock.unlock() }

        guard let db else { return [] }

        let sql = """
        SELECT word
        FROM entries
        WHERE word_len BETWEEN ? AND ?;
        """

        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else {
            throw OfflineDictionaryError.queryFailed(message: currentErrorMessage(db: db))
        }
        defer { sqlite3_finalize(statement) }

        sqlite3_bind_int(statement, 1, Int32(range.lowerBound))
        sqlite3_bind_int(statement, 2, Int32(range.upperBound))

        var words: [String] = []
        while true {
            let stepResult = sqlite3_step(statement)
            if stepResult == SQLITE_ROW {
                if let word = columnText(statement, index: 0) {
                    words.append(word)
                }
            } else if stepResult == SQLITE_DONE {
                break
            } else {
                throw OfflineDictionaryError.queryFailed(message: currentErrorMessage(db: db))
            }
        }
        return words
    }

    private func columnText(_ statement: OpaquePointer?, index: Int32) -> String? {
        guard let cString = sqlite3_column_text(statement, index) else { return nil }
        return String(cString: cString)
    }

    private func currentErrorMessage(db: OpaquePointer) -> String {
        sqlite3_errmsg(db).map { String(cString: $0) } ?? "Unknown SQLite error"
    }
}
