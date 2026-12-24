import Foundation

/// Rule- and table-based English lemmatizer handling irregular forms and regular inflections.
/// Exposed publicly so flashcard deduplication (#298) and custom dictionary lookup (#297)
/// share the exact same normalization rules as `DictionaryPipeline`.
public struct EnglishLemmatizer: WordLemmatizing, Sendable {
    private static let irregularForms: [String: String] = [
        // Irregular nouns
        "children": "child",
        "men": "man",
        "women": "woman",
        "people": "person",
        "feet": "foot",
        "teeth": "tooth",
        "geese": "goose",
        "mice": "mouse",
        "lives": "life",
        "knives": "knife",
        "wives": "wife",
        "leaves": "leaf",
        "wolves": "wolf",
        "analyses": "analysis",
        "indices": "index",
        // Irregular verbs
        "am": "be", "is": "be", "are": "be", "was": "be", "were": "be", "been": "be", "being": "be",
        "became": "become",
        "began": "begin", "begun": "begin",
        "broke": "break", "broken": "break",
        "brought": "bring",
        "built": "build",
        "bought": "buy",
        "caught": "catch",
        "chose": "choose", "chosen": "choose",
        "came": "come",
        "did": "do", "does": "do", "done": "do",
        "drew": "draw", "drawn": "draw",
        "drank": "drink", "drunk": "drink",
        "drove": "drive", "driven": "drive",
        "ate": "eat", "eaten": "eat",
        "fell": "fall", "fallen": "fall",
        "felt": "feel",
        "found": "find",
        "flew": "fly", "flown": "fly",
        "forgot": "forget", "forgotten": "forget",
        "got": "get", "gotten": "get",
        "gave": "give", "given": "give",
        "went": "go", "gone": "go", "goes": "go",
        "grew": "grow", "grown": "grow",
        "had": "have", "has": "have",
        "heard": "hear",
        "held": "hold",
        "kept": "keep",
        "knew": "know", "known": "know",
        "left": "leave",
        "lost": "lose",
        "made": "make",
        "met": "meet",
        "paid": "pay",
        "ran": "run",
        "said": "say",
        "saw": "see", "seen": "see",
        "sent": "send",
        "sang": "sing", "sung": "sing",
        "sat": "sit",
        "slept": "sleep",
        "spoke": "speak", "spoken": "speak",
        "spent": "spend",
        "stood": "stand",
        "swam": "swim", "swum": "swim",
        "took": "take", "taken": "take",
        "taught": "teach",
        "told": "tell",
        "thought": "think",
        "threw": "throw", "thrown": "throw",
        "understood": "understand",
        "wore": "wear", "worn": "wear",
        "won": "win",
        "wrote": "write", "written": "write",
        // Irregular adjectives
        "better": "good", "best": "good",
        "worse": "bad", "worst": "bad",
        "less": "little", "least": "little"
    ]

    public init() {}

    public func lemmatize(_ word: String) -> String {
        let normalized = word.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalized.isEmpty else { return "" }
        return candidates(for: normalized).first ?? normalized
    }

    public func candidates(for word: String) -> [String] {
        let normalized = word.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalized.isEmpty else { return [] }

        var results: [String] = []
        var seen: Set<String> = []

        func append(_ candidate: String) {
            guard !candidate.isEmpty, candidate != normalized, !seen.contains(candidate) else { return }
            seen.insert(candidate)
            results.append(candidate)
        }

        if let irregular = Self.irregularForms[normalized] {
            append(irregular)
        }

        // Progressive: -ing
        if normalized.hasSuffix("ing"), normalized.count > 4 {
            let stem = String(normalized.dropLast(3))
            if stem.hasSuffix("y"), stem.count > 1 {
                append(String(stem.dropLast()) + "ie")
            }
            if hasDoubledFinalConsonant(stem) {
                append(String(stem.dropLast()))
            }
            append(stem)
            append(stem + "e")
        }

        // Past tense / participle: -ed
        if normalized.hasSuffix("ied"), normalized.count > 4 {
            append(String(normalized.dropLast(3)) + "y")
        } else if normalized.hasSuffix("ed"), normalized.count > 3 {
            let stem = String(normalized.dropLast(2))
            if hasDoubledFinalConsonant(stem) {
                append(String(stem.dropLast()))
            }
            append(stem)
            append(stem + "e")
        }

        // Superlative: -est
        if normalized.hasSuffix("iest"), normalized.count > 5 {
            append(String(normalized.dropLast(4)) + "y")
        } else if normalized.hasSuffix("est"), normalized.count > 4 {
            let stem = String(normalized.dropLast(3))
            if hasDoubledFinalConsonant(stem) {
                append(String(stem.dropLast()))
            }
            append(stem)
            append(stem + "e")
        }

        // Comparative: -er
        if normalized.hasSuffix("ier"), normalized.count > 4 {
            append(String(normalized.dropLast(3)) + "y")
        } else if normalized.hasSuffix("er"), normalized.count > 3 {
            let stem = String(normalized.dropLast(2))
            if hasDoubledFinalConsonant(stem) {
                append(String(stem.dropLast()))
            }
            append(stem)
            append(stem + "e")
        }

        // Plurals / 3rd-person singular: -ies, -ves, -es, -s
        if normalized.hasSuffix("ies"), normalized.count > 3 {
            append(String(normalized.dropLast(3)) + "y")
        }
        if normalized.hasSuffix("ves"), normalized.count > 3 {
            let stem = String(normalized.dropLast(3))
            append(stem + "fe")
            append(stem + "f")
        }
        if normalized.hasSuffix("es"), normalized.count > 3 {
            let stem = String(normalized.dropLast(2))
            append(stem)
        }
        if normalized.hasSuffix("s"),
           !normalized.hasSuffix("ss"),
           !normalized.hasSuffix("us"),
           !normalized.hasSuffix("is"),
           normalized.count > 2 {
            append(String(normalized.dropLast()))
        }

        return results
    }

    private func hasDoubledFinalConsonant(_ stem: String) -> Bool {
        guard stem.count >= 3 else { return false }
        let chars = Array(stem)
        let last = chars[chars.count - 1]
        let prev = chars[chars.count - 2]
        guard last == prev else { return false }
        return !"aeiou".contains(last)
    }
}
