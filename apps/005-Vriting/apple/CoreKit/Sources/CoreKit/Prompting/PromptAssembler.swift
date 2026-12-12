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

    public static let dictateLanguageDirective = """
    Preserve the speaker's original spoken language and intentional mixed-language phrasing (for example, Mandarin mixed with English technical terms). When writing Chinese, use Traditional Chinese (繁體中文, Taiwan usage and terminology) and NEVER output Simplified Chinese characters. Do NOT translate foreign words or convert the speaker's language into another language.
    """

    public static func assemble(
        mode: SessionMode,
        preset: PromptPreset,
        translationTargetLanguage: TranslationTargetLanguage = .traditionalChinese,
        dictionaryEntries: [DictionaryEntry] = []
    ) -> AssembledPrompt {
        let base: AssembledPrompt
        switch mode {
        case .dictate:
            base = assembleDictate(preset: preset)
        case .translate:
            base = assembleTranslate(targetLanguage: translationTargetLanguage)
        case .askAI:
            base = assembleAskAI()
        }

        guard let dictionaryBlock = formatDictionaryBlock(dictionaryEntries) else {
            return base
        }

        return AssembledPrompt(
            systemInstruction: "\(base.systemInstruction)\n\n\(dictionaryBlock)",
            userPrompt: base.userPrompt
        )
    }

    private static func formatDictionaryBlock(_ entries: [DictionaryEntry]) -> String? {
        let lines: [String] = entries.compactMap { entry in
            let term = entry.term.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !term.isEmpty else { return nil }
            if let note = entry.normalizedNote {
                return "- \(term): \(note)"
            }
            return "- \(term)"
        }
        guard !lines.isEmpty else {
            return nil
        }

        return """
        Custom Dictionary (honor exact spelling, capitalization, and any pronunciation or preferred translation notes):
        \(lines.joined(separator: "\n"))
        """
    }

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

    private static func assembleDictate(preset: PromptPreset) -> AssembledPrompt {
        let systemInstruction = """
        You are Vriting, a voice-to-structured-text assistant operating in Dictate mode.
        Language requirement: \(dictateLanguageDirective)
        If the audio contains only silence, background noise, or no intelligible human speech, return ONLY the exact token \(noSpeechSentinel) and nothing else. Never invent or hallucinate content.
        Follow these Prompt Preset instructions carefully:
        \(preset.instructions.trimmingCharacters(in: .whitespacesAndNewlines))
        """

        let userPrompt = """
        Listen to the attached dictation audio and produce the final Structured Output.
        Language requirement: \(dictateLanguageDirective)
        If the audio contains only silence, background noise, or no intelligible human speech, return ONLY the exact token \(noSpeechSentinel) and nothing else. Never invent or hallucinate content.
        Return ONLY the final Structured Output ready to be pasted directly at the user's cursor. Do not add preambles, explanations, quotes, or markdown code fences unless the instructions specifically ask for them.
        """

        return AssembledPrompt(systemInstruction: systemInstruction, userPrompt: userPrompt)
    }

    private static func assembleTranslate(targetLanguage: TranslationTargetLanguage) -> AssembledPrompt {
        let systemInstruction = """
        You are Vriting, a voice translation assistant operating in Translate mode.
        Translate spoken speech from any source language strictly into \(targetLanguage.displayName).
        Language requirement: \(targetLanguage.promptDirective)
        If the audio contains only silence, background noise, or no intelligible human speech, return ONLY the exact token \(noSpeechSentinel) and nothing else. Never invent or hallucinate content.
        """

        let userPrompt = """
        Listen to the attached audio and translate it into \(targetLanguage.displayName).
        Language requirement: \(targetLanguage.promptDirective)
        If the audio contains only silence, background noise, or no intelligible human speech, return ONLY the exact token \(noSpeechSentinel) and nothing else. Never invent or hallucinate content.
        Return ONLY the final translated Structured Output ready to be pasted directly at the user's cursor. Do not add preambles, explanations, quotes, or markdown code fences.
        """

        return AssembledPrompt(systemInstruction: systemInstruction, userPrompt: userPrompt)
    }

    private static func assembleAskAI() -> AssembledPrompt {
        let systemInstruction = """
        You are Vriting, a voice AI assistant operating in Ask AI mode with Google Search grounding enabled.
        Answer the user's spoken question accurately and concisely in Markdown.
        Match the speaker's language; when responding in Chinese, use Traditional Chinese (繁體中文, Taiwan usage) and NEVER Simplified Chinese.
        Format your response using these exact delimiters:
        \(AskAIResponseParser.questionDelimiter)
        <concise transcription of the user's spoken question>
        \(AskAIResponseParser.answerDelimiter)
        <clear, accurate Markdown answer>
        If the audio contains only silence, background noise, or no intelligible human speech, return ONLY the exact token \(noSpeechSentinel) and nothing else. Never invent or hallucinate content.
        """

        let userPrompt = """
        Listen to the attached spoken question, transcribe it after \(AskAIResponseParser.questionDelimiter), and provide a clear, accurate Markdown answer after \(AskAIResponseParser.answerDelimiter).
        If the audio contains only silence, background noise, or no intelligible human speech, return ONLY the exact token \(noSpeechSentinel) and nothing else.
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
