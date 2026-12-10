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
        #expect(assembled.userPrompt.contains("Traditional Chinese"))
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
        #expect(assembled.userPrompt.lowercased().contains("same language"))
    }
}
