import Foundation
import Testing
@testable import DelphinCore

@Suite("DelphinProxyDefaults")
struct DelphinProxyDefaultsTests {

    @Test("Provides zero-config default proxy base URL and supports DELPHIN_PROXY_BASE_URL override")
    func resolvesDefaultAndEnvironmentOverride() {
        #expect(DelphinProxyDefaults.defaultBaseURL == URL(string: "https://api.delphin.app")!)
        #expect(DelphinProxyDefaults.environmentVariableName == "DELPHIN_PROXY_BASE_URL")

        let defaultResolved = DelphinProxyDefaults.resolvedBaseURL(environment: [:])
        #expect(defaultResolved == DelphinProxyDefaults.defaultBaseURL)

        let envResolved = DelphinProxyDefaults.resolvedBaseURL(
            environment: ["DELPHIN_PROXY_BASE_URL": "https://staging.delphin.workers.dev"]
        )
        #expect(envResolved == URL(string: "https://staging.delphin.workers.dev")!)

        // Invalid env falls back cleanly to defaultBaseURL
        let invalidEnvResolved = DelphinProxyDefaults.resolvedBaseURL(
            environment: ["DELPHIN_PROXY_BASE_URL": "not-a-valid-url"]
        )
        #expect(invalidEnvResolved == DelphinProxyDefaults.defaultBaseURL)
    }

    @Test("User override takes precedence over environment and default URL")
    func userOverridePrecedence() {
        let resolved = DelphinProxyDefaults.resolvedBaseURL(
            userOverride: "https://custom.delphin.app",
            environment: ["DELPHIN_PROXY_BASE_URL": "https://staging.delphin.workers.dev"]
        )
        #expect(resolved == URL(string: "https://custom.delphin.app")!)
    }
}
