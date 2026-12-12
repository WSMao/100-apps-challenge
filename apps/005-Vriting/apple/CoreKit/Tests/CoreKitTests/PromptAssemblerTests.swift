import Foundation
import Testing
@testable import CoreKit

@Suite("Slice 1 — Prompt Assembler")
struct PromptAssemblerTests {
    @Test("assembles built-in default preset with target language directive")
    func assemblesBuiltInDefaultWithLanguage() {
        let preset = PromptPreset.builtInDefault
        let assembled = PromptAssembler.assemble(preset: preset, targetLanguage: .traditionalChinese)

        #expect(assembled.systemInstruction.contains(preset.instructions))
        #expect(assembled.systemInstruction.contains("Traditional Chinese"))
        #expect(assembled.systemInstruction.contains("NEVER output Simplified Chinese"))
        #expect(assembled.userPrompt.contains("Traditional Chinese"))
        #expect(assembled.userPrompt.contains("NEVER output Simplified Chinese"))
        #expect(assembled.userPrompt.contains("ONLY"))
    }

    @Test("auto target language instructs model to preserve spoken language")
    func autoLanguagePreservesSpokenLanguage() {
        let preset = PromptPreset(
            name: "Email Draft",
            instructions: "Rewrite into a concise professional email."
        )
        let assembled = PromptAssembler.assemble(preset: preset, targetLanguage: .auto)

        #expect(assembled.systemInstruction.contains("concise professional email"))
        #expect(assembled.systemInstruction.lowercased().contains("same language"))
        #expect(assembled.userPrompt.lowercased().contains("same language"))
    }

    @Test("defaultForSystemLocale selects Traditional Chinese for zh-Hant/TW/HK locales")
    func defaultsTargetLanguageFromSystemLocale() {
        #expect(TargetLanguage.defaultForSystemLocale(preferredLanguages: ["zh-Hant-TW"]) == .traditionalChinese)
        #expect(TargetLanguage.defaultForSystemLocale(preferredLanguages: ["zh-TW"]) == .traditionalChinese)
        #expect(TargetLanguage.defaultForSystemLocale(preferredLanguages: ["zh-HK"]) == .traditionalChinese)
        #expect(TargetLanguage.defaultForSystemLocale(preferredLanguages: ["zh-Hans-CN"]) == .simplifiedChinese)
        #expect(TargetLanguage.defaultForSystemLocale(preferredLanguages: ["en-US"]) == .auto)
        #expect(TargetLanguage.defaultForSystemLocale(preferredLanguages: []) == .auto)
    }

    @Test("instructs model to return [[NO_SPEECH]] sentinel on silence and detects sentinel outputs")
    func noSpeechSentinelInstructionsAndDetection() {
        let assembled = PromptAssembler.assemble(preset: .builtInDefault, targetLanguage: .traditionalChinese)
        #expect(assembled.systemInstruction.contains(PromptAssembler.noSpeechSentinel))
        #expect(assembled.userPrompt.contains(PromptAssembler.noSpeechSentinel))

        #expect(PromptAssembler.isNoSpeechOutput("[[NO_SPEECH]]") == true)
        #expect(PromptAssembler.isNoSpeechOutput("  `[[no_speech]]` \n ") == true)
        #expect(PromptAssembler.isNoSpeechOutput("   ") == true)
        #expect(PromptAssembler.isNoSpeechOutput("- 正常輸出") == false)
    }

    @Test("Dictate mode explicitly preserves original spoken language and mixed-language phrasing without translating")
    func dictateModePreservesMixedLanguageWithoutTranslating() {
        let preset = PromptPreset(
            name: "Clean Notes",
            instructions: "Clean up filler words and format concisely."
        )
        let assembled = PromptAssembler.assemble(
            mode: .dictate,
            preset: preset,
            translationTargetLanguage: .english
        )

        #expect(assembled.systemInstruction.contains(preset.instructions))
        #expect(assembled.systemInstruction.lowercased().contains("do not translate"))
        #expect(assembled.systemInstruction.lowercased().contains("mixed-language"))
        #expect(assembled.systemInstruction.contains("Traditional Chinese"))
        #expect(assembled.userPrompt.lowercased().contains("do not translate"))
        #expect(assembled.userPrompt.contains(PromptAssembler.noSpeechSentinel))
    }

    @Test("Translate mode assembles strict translation-only prompt for selected TranslationTargetLanguage without leaking Dictate preset")
    func translateModeAssemblesStrictTranslationOnlyPromptForTargetLanguage() {
        let dictatePreset = PromptPreset(
            name: "Coding Prompt",
            instructions: "UNIQUE_DICTATE_PRESET_MARKER: Format as GitHub issue with Acceptance Criteria."
        )
        let assembled = PromptAssembler.assemble(
            mode: .translate,
            preset: dictatePreset,
            translationTargetLanguage: .japanese
        )

        #expect(assembled.systemInstruction.contains("Translate mode"))
        #expect(assembled.systemInstruction.contains(TranslationTargetLanguage.japanese.promptDirective))
        #expect(assembled.systemInstruction.contains(PromptAssembler.noSpeechSentinel))
        #expect(!assembled.systemInstruction.contains("UNIQUE_DICTATE_PRESET_MARKER"))
        #expect(!assembled.systemInstruction.lowercased().contains("do not translate"))

        #expect(assembled.userPrompt.contains("Japanese"))
        #expect(assembled.userPrompt.contains(TranslationTargetLanguage.japanese.promptDirective))
        #expect(assembled.userPrompt.lowercased().contains("do not add preambles"))
        #expect(assembled.userPrompt.contains(PromptAssembler.noSpeechSentinel))
    }
}
