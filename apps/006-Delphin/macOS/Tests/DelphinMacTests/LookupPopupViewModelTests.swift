import Foundation
import Testing
import DelphinCore
@testable import DelphinMacKit

private struct StubDictionaryLookup: DictionaryLookingUp {
    let handler: @Sendable (String) async -> DictionaryLookupResult

    func lookup(query: String) async -> DictionaryLookupResult {
        await handler(query)
    }
}

@MainActor
private final class SpyAudioPlayer: AudioDataPlaying {
    var playedData: [Data] = []
    var stopCount = 0

    func play(data: Data) async throws {
        playedData.append(data)
    }

    func stop() {
        stopCount += 1
    }
}

@MainActor
private final class SpySpeechSynthesizer: SpeechSynthesizing {
    var spokenTexts: [(text: String, language: String)] = []
    var stopCount = 0

    func speak(_ text: String, language: String) async {
        spokenTexts.append((text, language))
    }

    func stop() {
        stopCount += 1
    }
}

@Suite("LookupPopupViewModel")
@MainActor
struct LookupPopupViewModelTests {

    private func makeSampleEntry(
        word: String = "serendipity",
        lemma: String = "serendipity",
        source: DictionaryEntrySource = .offline
    ) -> DictionaryEntry {
        DictionaryEntry(
            word: word,
            lemma: lemma,
            kkPhonetic: "[͵sɛrənˋdɪpətɪ]",
            definitions: [
                DictionaryDefinition(partOfSpeech: "n.", meaning: "意外發現珍奇事物的運氣；機緣湊巧")
            ],
            examples: [
                BilingualExample(english: "Finding that book was pure serendipity.", traditionalChinese: "找到那本書純屬機緣湊巧。"),
                BilingualExample(english: "Many scientific breakthroughs happen by serendipity.", traditionalChinese: "許多科學突破都是偶然發生的。"),
                BilingualExample(english: "She believes in the serendipity of travel.", traditionalChinese: "她相信旅行中的意外驚喜。")
            ],
            audioURL: nil,
            source: source
        )
    }

    @Test("Hides bottom AI follow-up input in Phase 1 and renders standard lookup result")
    func rendersStandardLookupAndHidesAIInputInPhase1() async throws {
        let entry = makeSampleEntry()
        let container = try FlashcardRepository.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let pronunciation = PronunciationService(
            audioPlayer: SpyAudioPlayer(),
            speechSynthesizer: SpySpeechSynthesizer()
        )
        let lookup = StubDictionaryLookup { _ in .found(entry) }

        let vm = LookupPopupViewModel(
            dictionaryLookup: lookup,
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciation
        )

        #expect(vm.isAIFollowUpInputEnabled == false)

        await vm.lookup(
            query: "serendipity",
            contextSentence: "Finding that book was pure serendipity.",
            sourceApp: "com.apple.Safari"
        )

        #expect(vm.state == .found(entry))
        #expect(vm.isCustomEntry == false)
        #expect(vm.lookupHistory.count == 1)
        #expect(vm.lookupHistory.first?.resolvedWord == "serendipity")
    }

    @Test("Flags custom dictionary badge when entry source is custom")
    func flagsCustomDictionaryBadge() async throws {
        let customEntry = makeSampleEntry(word: "FSRS", lemma: "fsrs", source: .custom)
        let container = try FlashcardRepository.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let pronunciation = PronunciationService(
            audioPlayer: SpyAudioPlayer(),
            speechSynthesizer: SpySpeechSynthesizer()
        )

        let vm = LookupPopupViewModel(
            dictionaryLookup: StubDictionaryLookup { _ in .found(customEntry) },
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciation
        )

        await vm.lookup(query: "FSRS")

        #expect(vm.isCustomEntry == true)
        #expect(vm.state == .found(customEntry))
    }

    @Test("Shows 查無此單字 on miss and re-queries in place when clicking a suggestion")
    func showsNotFoundAndRetriesSuggestionInPlace() async throws {
        let resolved = makeSampleEntry(word: "serendipity", lemma: "serendipity")
        let container = try FlashcardRepository.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let pronunciation = PronunciationService(
            audioPlayer: SpyAudioPlayer(),
            speechSynthesizer: SpySpeechSynthesizer()
        )
        let lookup = StubDictionaryLookup { query in
            if query == "serendpity" {
                return .notFound(query: query, suggestions: ["serendipity", "serenity"])
            }
            return .found(resolved)
        }

        let vm = LookupPopupViewModel(
            dictionaryLookup: lookup,
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciation
        )

        await vm.lookup(
            query: "serendpity",
            contextSentence: "Pure serendpity in action.",
            sourceApp: "com.apple.Preview"
        )

        #expect(vm.state == .notFound(query: "serendpity", message: "查無此單字", suggestions: ["serendipity", "serenity"]))

        await vm.retryWithSuggestion("serendipity")

        #expect(vm.state == .found(resolved))
        #expect(vm.currentContextSentence == "Pure serendpity in action.")
        #expect(vm.currentSourceApp == "com.apple.Preview")
    }

    @Test("One-click Add to Flashcards saves context and accumulates encounters on repeat saves")
    func savesFlashcardAndAccumulatesContexts() async throws {
        let entry = makeSampleEntry(word: "running", lemma: "run")
        let container = try FlashcardRepository.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let pronunciation = PronunciationService(
            audioPlayer: SpyAudioPlayer(),
            speechSynthesizer: SpySpeechSynthesizer()
        )

        let vm = LookupPopupViewModel(
            dictionaryLookup: StubDictionaryLookup { _ in .found(entry) },
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciation
        )

        await vm.lookup(query: "running", contextSentence: "She is running fast.", sourceApp: "com.apple.Safari")
        let firstCard = try vm.saveToFlashcards()

        #expect(firstCard?.lemma == "run")
        #expect(vm.isSavedToFlashcards == true)
        #expect(vm.savedEncounterCount == 1)

        await vm.lookup(query: "running", contextSentence: "Running daily improves stamina.", sourceApp: "com.apple.Books")
        let secondCard = try vm.saveToFlashcards()

        #expect(secondCard?.id == firstCard?.id)
        #expect(vm.savedEncounterCount == 2)
        #expect((secondCard?.contexts ?? []).count == 2)
    }

    @Test("Plays word and example sentence pronunciation via PronunciationService")
    func playsWordAndExampleSentences() async throws {
        let entry = makeSampleEntry()
        let container = try FlashcardRepository.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let speechSpy = SpySpeechSynthesizer()
        let pronunciation = PronunciationService(
            audioPlayer: SpyAudioPlayer(),
            speechSynthesizer: speechSpy
        )

        let vm = LookupPopupViewModel(
            dictionaryLookup: StubDictionaryLookup { _ in .found(entry) },
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciation
        )

        await vm.lookup(query: "serendipity")
        await vm.playWord()
        await vm.playExample(at: 1)

        #expect(speechSpy.spokenTexts.count == 2)
        #expect(speechSpy.spokenTexts[0].text == "serendipity")
        #expect(speechSpy.spokenTexts[1].text == "Many scientific breakthroughs happen by serendipity.")
    }

    @Test("Not-found word can be added to Custom Dictionary and immediately re-queried")
    func addsNotFoundWordToCustomDictionaryAndRequeries() async throws {
        let modelContainer = DelphinAppContainer.makeUnifiedModelContainer(inMemory: true)
        let flashcardRepo = FlashcardRepository(modelContainer: modelContainer)
        let customRepo = CustomDictionaryRepository(modelContainer: modelContainer)
        let customProvider = SwiftDataCustomDictionaryProvider(repository: customRepo)
        let pipeline = try DictionaryPipeline.defaultOffline(customProvider: customProvider)
        let pronunciation = PronunciationService(
            audioPlayer: SpyAudioPlayer(),
            speechSynthesizer: SpySpeechSynthesizer()
        )

        let vm = LookupPopupViewModel(
            dictionaryLookup: pipeline,
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciation,
            customDictionaryRepository: customRepo
        )

        #expect(vm.canAddToCustomDictionary == true)

        await vm.lookup(query: "DelphinTestTerm")
        if case .notFound(let query, _, _) = vm.state {
            #expect(query == "DelphinTestTerm")
        } else {
            Issue.record("Expected .notFound before adding to custom dictionary, got \(vm.state)")
        }

        let created = try await vm.addWordToCustomDictionary(
            term: "DelphinTestTerm",
            phonetic: "/ˈdɛl.fɪn/",
            definition: "自定義專有名詞釋義",
            examplesText: "DelphinTestTerm is stored locally.\nSecond example line."
        )
        #expect(created.term == "DelphinTestTerm")

        if case .found(let entry) = vm.state {
            #expect(entry.word == "DelphinTestTerm")
            #expect(entry.definitions.first?.meaning == "自定義專有名詞釋義")
            #expect(entry.examples.count == 2)
            #expect(vm.isCustomEntry == true)
        } else {
            Issue.record("Expected .found after adding to custom dictionary, got \(vm.state)")
        }
    }
}
