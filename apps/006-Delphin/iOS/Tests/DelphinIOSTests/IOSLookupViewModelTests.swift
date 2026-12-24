import Foundation
import SwiftData
import Testing
@testable import DelphinIOSKit
import DelphinCore

@MainActor
final class SpyAudioPlayer: AudioDataPlaying {
    private(set) var playedDataCount = 0
    private(set) var stopCount = 0

    func play(data: Data) async throws {
        playedDataCount += 1
    }

    func stop() {
        stopCount += 1
    }
}

@MainActor
final class SpySpeechSynthesizer: SpeechSynthesizing {
    private(set) var spokenTexts: [String] = []
    private(set) var stopCount = 0

    func speak(_ text: String, language: String) async {
        spokenTexts.append(text)
    }

    func stop() {
        stopCount += 1
    }
}

struct StubOfflineStore: OfflineDictionaryStoring {
    let entries: [String: DictionaryEntry]

    func lookup(word: String) throws -> DictionaryEntry? {
        entries[word.lowercased()]
    }

    func candidateWords(lengthIn range: ClosedRange<Int>) throws -> [String] {
        entries.keys.filter { range.contains($0.count) }
    }
}

@Suite("Slice 2: iOS Lookup ViewModel (3-Tier Pipeline, Flashcard Save, Pronunciation, Suggestions)")
struct IOSLookupViewModelTests {

    @MainActor
    private func makeFixtures() throws -> (
        container: ModelContainer,
        flashcardRepo: FlashcardRepository,
        customRepo: CustomDictionaryRepository,
        speechSpy: SpySpeechSynthesizer,
        viewModel: IOSLookupViewModel
    ) {
        let container = try DelphinSyncContainerFactory.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let customRepo = CustomDictionaryRepository(modelContainer: container)
        let customProvider = SwiftDataCustomDictionaryProvider(repository: customRepo)

        let offlineEntries: [String: DictionaryEntry] = [
            "algorithm": DictionaryEntry(
                word: "algorithm",
                lemma: "algorithm",
                kkPhonetic: "[ˈælgəˌrɪðəm]",
                definitions: [DictionaryDefinition(partOfSpeech: "n.", meaning: "演算法")],
                examples: [
                    BilingualExample(
                        english: "This sorting algorithm runs in O(n log n) time.",
                        traditionalChinese: "這個排序演算法的時間複雜度為 O(n log n)。"
                    )
                ],
                source: .offline
            ),
            "serendipity": DictionaryEntry(
                word: "serendipity",
                lemma: "serendipity",
                kkPhonetic: "[ˌsɛrənˈdɪpətɪ]",
                definitions: [DictionaryDefinition(partOfSpeech: "n.", meaning: "意外發現珍寶的運氣")],
                examples: [],
                source: .offline
            )
        ]

        let pipeline = DictionaryPipeline(
            offlineStore: StubOfflineStore(entries: offlineEntries),
            customProvider: customProvider
        )
        let speechSpy = SpySpeechSynthesizer()
        let pronunciation = PronunciationService(
            audioPlayer: SpyAudioPlayer(),
            speechSynthesizer: speechSpy
        )

        let viewModel = IOSLookupViewModel(
            pipeline: pipeline,
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciation
        )

        return (container, flashcardRepo, customRepo, speechSpy, viewModel)
    }

    @Test("Lookup prioritizes Custom Dictionary and sets custom badge")
    @MainActor
    func lookupCustomDictionaryEntryShowsCustomBadge() async throws {
        let fixtures = try makeFixtures()
        _ = try await fixtures.customRepo.create(
            term: "FSRS",
            phonetic: "[ˌɛf ɛs ɑr ˈɛs]",
            definition: "自由間隔重複排程演算法",
            examples: ["Delphin uses FSRS to schedule reviews."]
        )

        await fixtures.viewModel.lookup("FSRS")

        #expect(fixtures.viewModel.currentEntry?.word == "FSRS")
        #expect(fixtures.viewModel.isCurrentEntryCustom == true)
        #expect(fixtures.viewModel.currentEntry?.definitions.first?.meaning == "自由間隔重複排程演算法")
    }

    @Test("One-tap save persists flashcard with context and deduplicates repeated saves")
    @MainActor
    func lookupAndSaveFlashcardWithContext() async throws {
        let fixtures = try makeFixtures()
        let fixedNow = Date(timeIntervalSince1970: 1_765_000_000)

        await fixtures.viewModel.lookup(
            "algorithm",
            contextSentence: "The search algorithm is fast.",
            sourceApp: "Safari",
            sourceURL: "https://example.com/algo"
        )

        #expect(fixtures.viewModel.currentEntry?.word == "algorithm")
        #expect(fixtures.viewModel.isCurrentEntryCustom == false)

        let saved1 = fixtures.viewModel.saveCurrentEntryToFlashcards(now: fixedNow)
        #expect(saved1 != nil)
        #expect(saved1?.encounterCount == 1)
        #expect(saved1?.contexts?.count == 1)
        #expect(fixtures.viewModel.saveBannerMessage != nil)

        // Second lookup with different context accumulates on the same lemma card
        await fixtures.viewModel.lookup(
            "algorithm",
            contextSentence: "We optimized the scheduling algorithm.",
            sourceApp: "PDF Reader"
        )
        let saved2 = fixtures.viewModel.saveCurrentEntryToFlashcards(now: fixedNow.addingTimeInterval(60))
        #expect(saved2?.id == saved1?.id)
        #expect(saved2?.encounterCount == 2)
        #expect(saved2?.contexts?.count == 2)
        #expect(try fixtures.flashcardRepo.fetchAll().count == 1)
    }

    @Test("Word and example sentence pronunciation invoke PronunciationService")
    @MainActor
    func wordAndSentencePronunciation() async throws {
        let fixtures = try makeFixtures()
        await fixtures.viewModel.lookup("algorithm")

        await fixtures.viewModel.playCurrentWord()
        #expect(fixtures.speechSpy.spokenTexts.contains("algorithm"))

        let example = try #require(fixtures.viewModel.currentEntry?.examples.first)
        await fixtures.viewModel.playExample(example, index: 0)
        #expect(fixtures.speechSpy.spokenTexts.contains("This sorting algorithm runs in O(n log n) time."))
    }

    @Test("Misspelled query surfaces Did you mean suggestions and selecting one resolves the entry")
    @MainActor
    func misspelledQuerySuggestionsAndSelection() async throws {
        let fixtures = try makeFixtures()

        await fixtures.viewModel.lookup("algoritm")
        #expect(fixtures.viewModel.currentEntry == nil)
        #expect(fixtures.viewModel.suggestions.contains("algorithm"))

        await fixtures.viewModel.selectSuggestion("algorithm")
        #expect(fixtures.viewModel.query == "algorithm")
        #expect(fixtures.viewModel.currentEntry?.word == "algorithm")
        #expect(fixtures.viewModel.suggestions.isEmpty)
    }
}
