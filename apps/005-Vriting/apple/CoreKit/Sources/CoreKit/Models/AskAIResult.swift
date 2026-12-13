import Foundation

public struct AskAIResult: Equatable, Hashable, Codable, Sendable {
    public let question: String
    public let answer: String
    public let createdAt: Date

    public init(question: String, answer: String, createdAt: Date = Date()) {
        self.question = question
        self.answer = answer
        self.createdAt = createdAt
    }
}

public enum AskAIResponseParser {
    public static let questionDelimiter = "[[QUESTION]]"
    public static let answerDelimiter = "[[ANSWER]]"
    public static let defaultQuestionFallback = "Voice Question"

    public static func parse(_ rawText: String, createdAt: Date = Date()) -> AskAIResult {
        let trimmedFull = rawText.trimmingCharacters(in: .whitespacesAndNewlines)

        guard let questionRange = trimmedFull.range(of: questionDelimiter),
              let answerRange = trimmedFull.range(of: answerDelimiter, range: questionRange.upperBound..<trimmedFull.endIndex)
        else {
            return AskAIResult(
                question: defaultQuestionFallback,
                answer: trimmedFull,
                createdAt: createdAt
            )
        }

        let extractedQuestion = trimmedFull[questionRange.upperBound..<answerRange.lowerBound]
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let extractedAnswer = trimmedFull[answerRange.upperBound..<trimmedFull.endIndex]
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let resolvedQuestion = extractedQuestion.isEmpty ? defaultQuestionFallback : extractedQuestion
        let resolvedAnswer = extractedAnswer.isEmpty ? trimmedFull : extractedAnswer

        return AskAIResult(
            question: resolvedQuestion,
            answer: resolvedAnswer,
            createdAt: createdAt
        )
    }
}
