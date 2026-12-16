import Foundation
import Testing
@testable import DelphinIOSKit
import DelphinCore

@Suite("iOS App Shell & LookupWordIntent Shortcuts Integration")
struct LookupWordIntentTests {

    @Test("LookupWordIntentExecutor resolves known English words directly via DelphinCore")
    func resolvesKnownWordDirectly() async throws {
        let pipeline = try DictionaryPipeline.defaultOffline()
        let executor = LookupWordIntentExecutor(pipeline: pipeline)

        let output = await executor.lookup(word: "apple")

        #expect(output.found == true)
        #expect(output.lemma.lowercased() == "apple")
        #expect(output.summary.contains("apple"))
        #expect(!output.summary.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    @Test("LookupWordIntentExecutor handles unknown and blank queries gracefully")
    func handlesUnknownAndBlankQueries() async throws {
        let pipeline = try DictionaryPipeline.defaultOffline()
        let executor = LookupWordIntentExecutor(pipeline: pipeline)

        let blankOutput = await executor.lookup(word: "   ")
        #expect(blankOutput.found == false)
        #expect(!blankOutput.summary.isEmpty)

        let unknownOutput = await executor.lookup(word: "zzzzxxxxqqqq")
        #expect(unknownOutput.found == false)
        #expect(unknownOutput.summary.contains("zzzzxxxxqqqq"))
    }

    @Test("DelphinAppScene constructs cleanly with a DelphinIOSEnvironment")
    @MainActor
    func constructsAppSceneWithEnvironment() throws {
        let env = try DelphinIOSEnvironment.inMemory(
            accountChecker: StubCloudAccountChecker(result: .available)
        )
        let scene = DelphinAppScene(environment: env)
        #expect(scene.environment === env)
    }
}
