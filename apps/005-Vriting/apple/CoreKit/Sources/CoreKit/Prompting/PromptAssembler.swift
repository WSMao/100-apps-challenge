import Foundation

public struct AssembledPrompt: Equatable, Sendable {
    public let systemInstruction: String
    public let userPrompt: String

    public init(systemInstruction: String, userPrompt: String) {
        self.systemInstruction = systemInstruction
        self.userPrompt = userPrompt
    }
}

public enum PromptAssembler {
    public static let noSpeechSentinel = "[[NO_SPEECH]]"

    public static func assemble(preset: PromptPreset, targetLanguage: TargetLanguage) -> AssembledPrompt {
        let systemInstruction = """
        You are Vriting, a voice-to-structured-text assistant.
        Language requirement: \(targetLanguage.promptDirective)
        If the audio contains only silence, background noise, or no intelligible human speech, return ONLY the exact token \(noSpeechSentinel) and nothing else. Never invent or hallucinate content.
        Follow these Prompt Preset instructions carefully:
        \(preset.instructions.trimmingCharacters(in: .whitespacesAndNewlines))
        """

        let userPrompt = """
        Listen to the attached dictation audio and produce the final Structured Output.
        Language requirement: \(targetLanguage.promptDirective)
        If the audio contains only silence, background noise, or no intelligible human speech, return ONLY the exact token \(noSpeechSentinel) and nothing else. Never invent or hallucinate content.
        Return ONLY the final Structured Output ready to be pasted directly at the user's cursor. Do not add preambles, explanations, quotes, or markdown code fences unless the instructions specifically ask for them.
        """

        return AssembledPrompt(systemInstruction: systemInstruction, userPrompt: userPrompt)
    }

    public static func isNoSpeechOutput(_ text: String) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return true
        }
        let unquoted = trimmed
            .trimmingCharacters(in: CharacterSet(charactersIn: "`\"'"))
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return unquoted.caseInsensitiveCompare(noSpeechSentinel) == .orderedSame
    }
}
