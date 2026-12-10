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
    public static func assemble(preset: PromptPreset, targetLanguage: TargetLanguage) -> AssembledPrompt {
        let systemInstruction = """
        You are Vriting, a voice-to-structured-text assistant.
        Language requirement: \(targetLanguage.promptDirective)
        Follow these Prompt Preset instructions carefully:
        \(preset.instructions.trimmingCharacters(in: .whitespacesAndNewlines))
        """

        let userPrompt = """
        Listen to the attached dictation audio and produce the final Structured Output.
        Language requirement: \(targetLanguage.promptDirective)
        Return ONLY the final Structured Output ready to be pasted directly at the user's cursor. Do not add preambles, explanations, quotes, or markdown code fences unless the instructions specifically ask for them.
        """

        return AssembledPrompt(systemInstruction: systemInstruction, userPrompt: userPrompt)
    }
}
