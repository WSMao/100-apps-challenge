import Foundation

/// Ranks spelling correction suggestions ("Did you mean...") using
/// Optimal String Alignment (Damerau-Levenshtein) edit distance.
public struct SpellingSuggester: Sendable {
    public let maxSuggestions: Int

    public init(maxSuggestions: Int = 5) {
        self.maxSuggestions = maxSuggestions
    }

    /// Maximum tolerated edit distance for a query of the given length.
    public func maxEditDistance(forQueryLength length: Int) -> Int {
        switch length {
        case ...4: return 1
        case 5...8: return 2
        default: return 3
        }
    }

    public func suggest(for query: String, candidates: [String]) -> [String] {
        let normalized = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalized.isEmpty, maxSuggestions > 0 else { return [] }

        let queryChars = Array(normalized)
        let threshold = maxEditDistance(forQueryLength: queryChars.count)

        var scored: [(word: String, distance: Int, sameFirst: Bool, commonPrefix: Int, lengthDiff: Int)] = []

        for candidate in candidates {
            let candidateLower = candidate.lowercased()
            guard candidateLower != normalized else { continue }
            let candidateChars = Array(candidateLower)
            let lengthDiff = abs(queryChars.count - candidateChars.count)
            guard lengthDiff <= threshold else { continue }

            let distance = damerauLevenshteinDistance(queryChars, candidateChars)
            guard distance <= threshold else { continue }

            let sameFirst = queryChars.first == candidateChars.first
            let commonPrefix = sharedPrefixLength(queryChars, candidateChars)
            scored.append((candidateLower, distance, sameFirst, commonPrefix, lengthDiff))
        }

        scored.sort { lhs, rhs in
            if lhs.distance != rhs.distance { return lhs.distance < rhs.distance }
            if lhs.sameFirst != rhs.sameFirst { return lhs.sameFirst && !rhs.sameFirst }
            if lhs.commonPrefix != rhs.commonPrefix { return lhs.commonPrefix > rhs.commonPrefix }
            if lhs.lengthDiff != rhs.lengthDiff { return lhs.lengthDiff < rhs.lengthDiff }
            return lhs.word < rhs.word
        }

        return Array(scored.prefix(maxSuggestions).map(\.word))
    }

    public func damerauLevenshteinDistance(_ source: [Character], _ target: [Character]) -> Int {
        let m = source.count
        let n = target.count
        if m == 0 { return n }
        if n == 0 { return m }

        var dp = Array(repeating: Array(repeating: 0, count: n + 1), count: m + 1)
        for i in 0...m { dp[i][0] = i }
        for j in 0...n { dp[0][j] = j }

        for i in 1...m {
            for j in 1...n {
                let cost = source[i - 1] == target[j - 1] ? 0 : 1
                var best = min(
                    dp[i - 1][j] + 1,       // deletion
                    dp[i][j - 1] + 1,       // insertion
                    dp[i - 1][j - 1] + cost // substitution
                )
                if i > 1 && j > 1 &&
                    source[i - 1] == target[j - 2] &&
                    source[i - 2] == target[j - 1] {
                    best = min(best, dp[i - 2][j - 2] + 1) // adjacent transposition
                }
                dp[i][j] = best
            }
        }
        return dp[m][n]
    }

    private func sharedPrefixLength(_ lhs: [Character], _ rhs: [Character]) -> Int {
        var count = 0
        for (a, b) in zip(lhs, rhs) {
            if a == b { count += 1 } else { break }
        }
        return count
    }
}
