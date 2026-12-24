import Foundation
import Testing
@testable import CoreKit

@Suite("Ask AI — AskAIResponseParser & PromptAssembler")
struct AskAIResponseParserTests {
    @Test("parses delimited spoken question and Markdown answer into AskAIResult")
    func parsesDelimitedQuestionAndMarkdownAnswer() {
        let raw = """
        [[QUESTION]]
        今天的美股狀況如何？

        [[ANSWER]]
        今天是 **2026 年 12 月 12 日**，美股休市。

        - 道瓊收跌 0.31%
        - 標普 500 上漲 0.28%
        """

        let fixedDate = Date(timeIntervalSince1970: 1_797_000_000)
        let result = AskAIResponseParser.parse(raw, createdAt: fixedDate)

        #expect(result.question == "今天的美股狀況如何？")
        #expect(result.answer == """
        今天是 **2026 年 12 月 12 日**，美股休市。

        - 道瓊收跌 0.31%
        - 標普 500 上漲 0.28%
        """)
        #expect(result.createdAt == fixedDate)
    }

    @Test("falls back to Voice Question and full trimmed text when delimiters are missing or incomplete")
    func fallsBackGracefullyWhenDelimitersMissing() {
        let plain = "  Swift 6 enforces strict concurrency checking by default.  \n"
        let parsedPlain = AskAIResponseParser.parse(plain)
        #expect(parsedPlain.question == "Voice Question")
        #expect(parsedPlain.answer == "Swift 6 enforces strict concurrency checking by default.")

        let missingQuestion = """
        [[QUESTION]]
           
        [[ANSWER]]
        Only answer body provided.
        """
        let parsedMissingQuestion = AskAIResponseParser.parse(missingQuestion)
        #expect(parsedMissingQuestion.question == "Voice Question")
        #expect(parsedMissingQuestion.answer == "Only answer body provided.")

        let onlyQuestionMarker = "[[QUESTION]]\nWhat is the weather?"
        let parsedOnlyQuestion = AskAIResponseParser.parse(onlyQuestionMarker)
        #expect(parsedOnlyQuestion.question == "Voice Question")
        #expect(parsedOnlyQuestion.answer == onlyQuestionMarker)
    }

    @Test("PromptAssembler Ask AI mode specifies question/answer delimiters, Markdown, and no-speech sentinel")
    func promptAssemblerAskAIIncludesDelimitersAndSentinel() {
        let assembled = PromptAssembler.assemble(mode: .askAI, preset: .builtInDefault)

        #expect(assembled.systemInstruction.contains(AskAIResponseParser.questionDelimiter))
        #expect(assembled.systemInstruction.contains(AskAIResponseParser.answerDelimiter))
        #expect(assembled.systemInstruction.contains(PromptAssembler.noSpeechSentinel))
        #expect(assembled.userPrompt.contains(AskAIResponseParser.questionDelimiter))
        #expect(assembled.userPrompt.contains(AskAIResponseParser.answerDelimiter))
        #expect(assembled.userPrompt.contains(PromptAssembler.noSpeechSentinel))
    }
}
