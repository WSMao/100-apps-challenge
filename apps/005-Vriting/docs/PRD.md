# Vriting (005) — Product Requirement Document (PRD)

## Vision

讓口述成為比打字更精準、更結構化的跨平台輸入方式。無論是在電腦上撰寫 AI Prompt、回覆郵件，或在手機上快速記錄想法，Vriting 都能將跳躍雜亂的口語思緒，即時收斂為可直接使用的結構化文字，逐步涵蓋 macOS、iOS、Windows 與 Android。

## Problem Statement

人腦思考與口述往往具有跳躍性、口誤與中英夾雜的特性；傳統語音聽寫工具僅提供逐字轉錄，使用者仍須花費大量時間手動刪改錯字與重排結構（例如條列式或段落整理），導致在寫作、下達 AI Prompt 或處理訊息時效率受限。

## Solution

Vriting 透過全域快捷鍵（預設單按 `Fn`）在任何應用程式中啟動一個無焦點的 **Pill Overlay**，直接將 **Dictation Session** 的音訊送交多模態大語言模型（Gemini Multimodal API），一步完成語意理解、口誤修正與結構化整理。產出的 **Structured Output** 會透過 **Target Insertion** 自動貼入當前游標焦點（無焦點時則自動寫入剪貼簿），同時永久保存為 **History Entry** 供隨時查閱與單鍵複製。

## User Stories

### Phase 1: macOS MVP

#### Menu Bar & App Lifecycle
1. [ ] As a macOS user, I want Vriting to run silently as a Menu Bar resident app without a Dock icon, so that it stays out of my way while remaining instantly accessible.
2. [ ] As a macOS user, I want to click the Menu Bar icon to open the main window containing History Entries and Settings, so that I can review past outputs and configure my preferences.
3. [ ] As a macOS user, I want the Menu Bar icon and menu to clearly reflect whether a Dictation Session is idle, recording, or processing, so that I always know the app's current state.

#### Global Hotkey & Dictation Session
1. [ ] As a macOS user, I want to press the global toggle shortcut (defaulting to the `Fn` key) once to start a Dictation Session from any foreground application, so that I can begin dictating without switching windows or losing cursor focus.
2. [ ] As a macOS user, I want to press the same global toggle shortcut a second time to stop recording and immediately submit the audio for structuring, so that the dictation flow feels effortless.
3. [ ] As a macOS user, I want to customize which global shortcut is used to start and stop a Dictation Session in Settings (with `Fn` as the default), so that I can tailor it to my preference or avoid conflicts with macOS system features.
4. [ ] As a macOS user, I want to press `Esc` or click a cancel control during a Dictation Session to abort it without calling the AI model, so that accidental triggers or botched recordings are discarded cleanly.

#### Pill Overlay & Visual Feedback
1. [ ] As a macOS user, I want a non-activating Pill Overlay to appear at the bottom-center of the active screen with live audio waveform feedback when recording starts, so that I know my microphone is actively capturing speech.
2. [ ] As a macOS user, I want the Pill Overlay to display an "AI Processing" indicator after I stop recording and then show a brief confirmation ("Pasted" or "Copied to Clipboard") before auto-hiding, so that I have clear end-to-end feedback.
3. [ ] As a macOS user, I want the Pill Overlay to notify me if the Gemini API request fails while automatically persisting the raw audio as a failed History Entry (with an option to retry immediately or later from History), so that a temporary network or quota error never loses my spoken thoughts.

#### Target Insertion & Clipboard Handling
1. [ ] As a macOS user, I want Vriting to detect if a text input element currently holds cursor focus and automatically paste the Structured Output at the cursor position, so that I don't have to manually paste.
2. [ ] As a macOS user, I want Vriting to automatically copy the Structured Output to the system clipboard when no text input focus is detected, so that I can paste it wherever I navigate next.
3. [ ] As a macOS user, I want the Structured Output to remain in my system clipboard after pasting by default (with an optional toggle in Settings to restore my previous clipboard content), while always saving the result as a History Entry regardless of whether an input focus existed, so that both my system clipboard and in-app History work seamlessly.

#### Prompt Presets & Language Preferences
1. [ ] As a macOS user, I want Vriting to ship with a built-in default Prompt Preset that turns messy speech into clean structured text in my preferred target language, so that it works well out of the box.
2. [ ] As a macOS user, I want to create, edit, and delete multiple custom Prompt Presets in Settings, so that I can tailor outputs for different scenarios such as AI prompts, emails, or meeting notes.
3. [ ] As a macOS user, I want to see the current Active Prompt on the Pill Overlay and switch it with one click before or during a Dictation Session, so that I can pick the best prompt right before submitting.

#### History Entries & Local Storage
1. [ ] As a macOS user, I want every submitted Dictation Session to be automatically saved as a History Entry—storing the Structured Output on success regardless of whether Target Insertion pasted into an input focus or copied to the clipboard, or storing the raw audio recording if the Gemini API request fails—so that nothing I dictate is ever lost.
2. [ ] As a macOS user, I want to browse my History Entries as a clean chronological list in the main window, where each row reveals Copy, Edit, and Delete icon buttons only on mouse hover, so that I can copy, modify, or remove any entry while keeping the interface uncluttered.
3. [ ] As a macOS user, I want failed History Entries in the History list to provide Play (listen to raw audio) and Retry actions (revealed on hover alongside Delete), replacing the entry in-place with the returned Structured Output once retry succeeds, so that I can recover from failures at my convenience.

#### AI Pipeline & Configuration
1. [ ] As a macOS user, I want Vriting to send my audio directly to the Gemini Multimodal Interactions API (`gemini-4-hydrogen` by default) together with the Active Prompt and language preference, so that speech recognition, error correction, and structuring happen in a single low-latency step.
2. [ ] As a developer/user, I want to customize the Gemini model ID in Settings while keeping the developer-provided API key injected at build time via a gitignored configuration, so that personal MVP testing requires no user-facing key setup.

### Phase 2: iOS Host App & Keyboard Extension (Planned)

#### iOS Host App & Shared Core
1. [ ] As an iOS user, I want a companion Host App that shares the core Gemini API, Prompt Presets, and History Entry storage with macOS, so that I can manage prompts and review history on my iPhone.

#### iOS Keyboard Extension
1. [ ] As an iOS user, I want a custom Vriting Keyboard Extension with a prominent toggle control to start and stop a Dictation Session from any iOS text field, so that I can dictate structured text anywhere on mobile.
2. [ ] As an iOS user, I want the Keyboard Extension to coordinate audio capture via the Host App and insert the resulting Structured Output directly into the active text field, so that it works seamlessly within Apple's extension sandbox limits.

### Phase 3: Cross-Platform Sync & Desktop/Mobile Expansion (Planned)

#### Cloud Sync & Public Distribution
1. [ ] As a cross-platform user, I want my History Entries and Prompt Presets to sync across macOS, iOS, Windows, and Android via a cloud backend (Supabase), so that my data follows me across all devices.
2. [ ] As a product maintainer, I want to route Gemini API requests through a lightweight backend proxy (e.g., Cloudflare Worker) before public distribution, so that API keys are never embedded in distributed client binaries.

#### Windows & Android Clients
1. [ ] As a Windows user, I want a native system-tray app with global hotkey, floating overlay, and cursor insertion, so that I have the same desktop experience on Windows.
2. [ ] As an Android user, I want a native Android app and IME (`InputMethodService`) for voice-to-structured-text dictation, so that I can use Vriting across all mobile platforms.

## Implementation Decisions

- **Workspace & Module Boundaries (`CoreKit` + Platform Targets)**:
  - `CoreKit` (Swift Package) encapsulates platform-agnostic domain models (`DictationSession`, `PromptPreset`, `HistoryEntry`, `UserPreferences`), the Gemini Multimodal API client, prompt assembly, audio recording abstraction, and the storage repository protocol.
  - The macOS target depends on `CoreKit` and implements macOS-specific system integrations: Menu Bar (`NSStatusItem` / `MenuBarExtra`), global `Fn` and fallback hotkey capture (`CGEventTap`), non-activating `NSPanel` for the **Pill Overlay**, and **Target Insertion** (`AXUIElement` focus detection + `NSPasteboard` + `CGEvent` `Cmd+V`).
- **Pill Overlay State Machine**:
  - `idle` → `recording(audioLevel, activePrompt)` → `processing(audioData)` → `completed(deliveryMode: pasted | copied)` → `idle` (auto-dismiss).
  - Error path: `processing` → `failed(historyEntryId, error)` persists the raw audio into a failed `HistoryEntry` (supporting Play & Retry from History, plus immediate retry/dismissal on the Pill Overlay); when retry succeeds, the `HistoryEntry` transitions in-place to completed with the returned `Structured Output`. Cancel path: `recording` → `idle` on `Esc` / cancel.
- **Storage Abstraction**:
  - Local-First persistence via SwiftData / SQLite behind a repository protocol, enabling future swap or sync adapter integration with Supabase (Auth + Postgres) without changing UI or domain logic.
- **API Key Injection & Migration Path (per ADR 0001)**:
  - MVP reads `GEMINI_API_KEY` injected at build time from a gitignored `Secrets.xcconfig` (with `.example` templates committed).
  - `CoreKit`'s Gemini client endpoint is configurable so public builds can switch to a Cloudflare Worker proxy without altering business logic.

## Testing Decisions

- **Public Seam Testing Philosophy**: Tests verify observable behavior through `CoreKit` public interfaces and protocol boundaries; internal state or private helpers are not coupled to tests. Network calls are stubbed at the `URLProtocol` boundary; system pasteboard/accessibility/hotkey interactions are abstracted behind protocols for unit testing.
- **Test Layers (aligned with Apple Native Testing Matrix)**:
  - **Domain, Prompt Assembly & State Machine (`Swift Testing` / `XCTest`)**: Verify `Pill Overlay` state transitions (including `Esc` cancellation and failed-audio retry retention), prompt substitution with target language, and API request/response parsing with `URLProtocol` stubs.
  - **Local Persistence (`In-Memory ModelContainer` / SQLite)**: Verify `HistoryEntry` and `PromptPreset` CRUD, Active Prompt selection persistence, and ordering guarantees.
  - **macOS UI & Accessibility (`XCUITest`)**: Verify Menu Bar window opening, History Entry list rendering, single-click copy, and Pill Overlay lifecycle in the macOS runner.

## Out of Scope

- Direct iOS Keyboard Extension, Windows, and Android implementations (deferred to Phase 2 and Phase 3).
- User authentication, account login, and real-time cloud sync (deferred to Phase 3).
- Public binary distribution and Cloudflare Worker API proxy deployment (deferred until pre-public distribution; see ADR 0001).
- Offline on-device speech-to-text fallback (MVP relies exclusively on Gemini Multimodal API).

## Further Notes

- Canonical domain terms are maintained in [GLOSSARY.md](../GLOSSARY.md).
- Architecture and API key security trade-offs are documented in [ADR 0001: Native Architecture and API Key Strategy](./adr/0001-native-architecture-and-api-key-strategy.md).
- Next step after reviewing this PRD: run `/to-tickets` to break Phase 1 into tracked GitHub Issues under the `app-005` label.
