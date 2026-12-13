# Vriting (005) — Product Requirement Document (PRD)

## Vision

讓口述成為比打字更精準、更結構化的跨平台輸入方式。無論是在電腦上整理思緒、即時翻譯成目標語言、免開瀏覽器語音問答，或在手機上快速記錄想法，Vriting 都能將跳躍雜亂的口語內容，即時轉化為可直接使用的結果，逐步涵蓋 macOS、iOS、Windows 與 Android。

## Problem Statement

人腦思考與口述往往具有跳躍性、口誤與中英夾雜的特性；傳統語音聽寫工具僅提供逐字轉錄，使用者仍須花費大量時間手動刪改錯字、重排結構、另開翻譯工具或切換瀏覽器查詢即時資訊，且特定專有名詞常被辨識錯誤或誤譯，導致寫作、下達 AI Prompt、跨語言溝通與即時查資料的效率受限。

## Solution

Vriting 透過三組全域快捷鍵在任何應用程式中啟動不同 **Session Mode** 的 **Dictation Session**，並於螢幕底部正中央顯示無焦點的 **Pill Overlay**，將語音與 **Dictionary** 上下文送交多模態大語言模型（Gemini Multimodal Interactions API）一步完成處理：
- **`Dictate`（預設 `Fn`）**：保留原口述語言與中英夾雜（預設繁體中文書寫規範、不做跨語言翻譯），依 **Active Prompt** 收斂為 **Structured Output** 並經由 **Target Insertion** 貼入游標或寫入剪貼簿。
- **`Translate`（預設 `Fn + Shift`）**：無論口述任何語言，皆翻譯為獨立設定的 **Translation Target Language**（可於 Pill Overlay 頂部即時切換），並經由 **Target Insertion** 輸出。
- **`Ask AI`（預設 `Fn + Space`）**：開啟 Google Search Grounding 即時聯網回答語音提問，於獨立浮動 **Answer Panel** 呈現辨識提問與 Markdown 回答（含單鍵複製，不觸發 Target Insertion）。

所有模式的執行結果（含失敗音訊的播放與重試）皆統一保存為附帶模式標籤的 **History Entry**，並於主視窗提供 **Dictionary** 詞彙管理分頁以確保專有名詞拼字與翻譯準確。

## User Stories

### Phase 1: macOS MVP (Completed)

#### Menu Bar & App Lifecycle
1. [x] As a macOS user, I want Vriting to run silently as a Menu Bar resident app without a Dock icon, so that it stays out of my way while remaining instantly accessible.
2. [x] As a macOS user, I want to click the Menu Bar icon to open the main window containing History Entries and Settings, so that I can review past outputs and configure my preferences.
3. [x] As a macOS user, I want the Menu Bar icon and menu to clearly reflect whether a Dictation Session is idle, recording, or processing, so that I always know the app's current state.

#### Global Hotkey & Dictation Session
1. [x] As a macOS user, I want to press the global toggle shortcut (defaulting to the `Fn` key) once to start a Dictation Session from any foreground application, so that I can begin dictating without switching windows or losing cursor focus.
2. [x] As a macOS user, I want to press the same global toggle shortcut a second time to stop recording and immediately submit the audio for structuring, so that the dictation flow feels effortless.
3. [x] As a macOS user, I want to customize which global shortcut is used to start and stop a Dictation Session in Settings (with `Fn` as the default), so that I can tailor it to my preference or avoid conflicts with macOS system features.
4. [x] As a macOS user, I want to press `Esc` or click a cancel control during a Dictation Session to abort it without calling the AI model, so that accidental triggers or botched recordings are discarded cleanly.

#### Pill Overlay & Visual Feedback
1. [x] As a macOS user, I want a non-activating Pill Overlay to appear at the bottom-center of the active screen with live audio waveform feedback when recording starts, so that I know my microphone is actively capturing speech.
2. [x] As a macOS user, I want the Pill Overlay to display a processing indicator after I stop recording and then show a brief confirmation ("Pasted" or "Copied to Clipboard") before auto-hiding, so that I have clear end-to-end feedback.
3. [x] As a macOS user, I want the Pill Overlay to notify me if the Gemini API request fails while automatically persisting the raw audio as a failed History Entry (with an option to retry immediately or later from History), so that a temporary network or quota error never loses my spoken thoughts.

#### Target Insertion & Clipboard Handling
1. [x] As a macOS user, I want Vriting to detect if a text input element currently holds cursor focus and automatically paste the Structured Output at the cursor position, so that I don't have to manually paste.
2. [x] As a macOS user, I want Vriting to automatically copy the Structured Output to the system clipboard when no text input focus is detected, so that I can paste it wherever I navigate next.
3. [x] As a macOS user, I want the Structured Output to remain in my system clipboard after pasting by default (with an optional toggle in Settings to restore my previous clipboard content), while always saving the result as a History Entry regardless of whether an input focus existed, so that both my system clipboard and in-app History work seamlessly.

#### Prompt Presets & Language Preferences
1. [x] As a macOS user, I want Vriting to ship with a built-in default Prompt Preset that turns messy speech into clean structured text, so that it works well out of the box.
2. [x] As a macOS user, I want to create, edit, and delete multiple custom Prompt Presets in Settings, so that I can tailor outputs for different scenarios such as AI prompts, emails, or meeting notes.
3. [x] As a macOS user, I want to see the current Active Prompt on the Pill Overlay and switch it with one click before or during a Dictation Session, so that I can pick the best prompt right before submitting.

#### History Entries & Local Storage
1. [x] As a macOS user, I want every submitted Dictation Session to be automatically saved as a History Entry—storing the Structured Output on success regardless of whether Target Insertion pasted into an input focus or copied to the clipboard, or storing the raw audio recording if the Gemini API request fails—so that nothing I dictate is ever lost.
2. [x] As a macOS user, I want to browse my History Entries as a clean chronological list in the main window, where each row reveals Copy, Edit, and Delete icon buttons only on mouse hover, so that I can copy, modify, or remove any entry while keeping the interface uncluttered.
3. [x] As a macOS user, I want failed History Entries in the History list to provide Play (listen to raw audio) and Retry actions (revealed on hover alongside Delete), replacing the entry in-place with the returned Structured Output once retry succeeds, so that I can recover from failures at my convenience.

#### AI Pipeline & Configuration
1. [x] As a macOS user, I want Vriting to send my audio directly to the Gemini Multimodal Interactions API (`gemini-4-hydrogen` by default) together with the Active Prompt, so that speech recognition, error correction, and structuring happen in a single low-latency step.
2. [x] As a developer/user, I want to customize the Gemini model ID in Settings while keeping the developer-provided API key injected at build time via a gitignored configuration, so that personal MVP testing requires no user-facing key setup.

---

### Phase 1.5: macOS Multi-Mode (`Dictate`, `Translate`, `Ask AI`) & `Dictionary` (Active)

#### Multi-Mode Global Shortcuts & Pill Overlay
1. [ ] As a macOS user, I want three distinct global toggle shortcuts—defaulting to `Fn` (`Dictate`), `Fn + Shift` (`Translate`), and `Fn + Space` (`Ask AI`)—each independently customizable in Settings, so that I can invoke the exact Session Mode I need from any foreground app without conflicts.
2. [ ] As a macOS user, I want to finish any active Dictation Session by pressing the same mode shortcut again, pressing `Fn` alone, or clicking the confirm (`✓`) button on the right side of the Pill Overlay (while cancelling via `Esc` or the left `✕` button), so that stopping recording is effortless regardless of which mode I started.
3. [ ] As a macOS user, I want the Pill Overlay to visually distinguish the active Session Mode via its top capsule—showing the Active Prompt selector for `Dictate`, a `"Translating to [Language ▼]"` quick-switcher for `Translate`, and an `"Ask AI"` badge for `Ask AI`—so that I always know which mode is active before submitting.

#### Dictate Mode (No-Translation Preservation) & Translate Mode
1. [ ] As a macOS user, I want `Dictate` mode to preserve my original spoken language and mixed-language phrasing (such as Mandarin mixed with English terms) using Traditional Chinese script conventions for Chinese without translating foreign words, so that technical and bilingual thoughts remain natural.
2. [ ] As a macOS user, I want `Translate` mode to translate my speech from any language into my selected Translation Target Language (supporting `Traditional Chinese (Taiwan)`, `English`, `Japanese`, `Korean`, `Simplified Chinese`, `Spanish`, `French`, and `German`) and deliver the result via Target Insertion, so that I can write fluently in another language by speaking naturally.
3. [ ] As a macOS user, I want to switch the Translation Target Language directly from the Pill Overlay during a `Translate` Dictation Session (as well as in Settings), so that I can change target languages on the fly without leaving my current app.

#### Ask AI Mode & Floating Answer Panel
1. [ ] As a macOS user, I want `Ask AI` mode (`Fn + Space`) to process my spoken question in a single Gemini Interactions API call with Google Search Grounding enabled, so that I get accurate, up-to-date answers (including real-time news or market information) without opening a browser.
2. [ ] As a macOS user, I want `Ask AI` results to appear in a floating, draggable, always-on-top Answer Panel centered on the active screen—showing my recognized spoken question (with a copy button) above a scrollable Markdown-rendered answer (with a copy button)—without triggering Target Insertion or overwriting my clipboard.
3. [ ] As a macOS user, I want the Answer Panel to stay open when I click other apps so I can reference the answer while working, dismiss via `Esc` or its close (`✕`) button, and automatically replace its content when I run a new `Ask AI` session.

#### Dictionary (Custom Vocabulary & Term Mapping)
1. [ ] As a macOS user, I want a dedicated `Dictionary` tab alongside `History` and `Settings` in the main window—featuring search, `All` / `Auto-added` / `Manually-added` filter pills, and a `New word` action—so that I can manage domain-specific terms cleanly.
2. [ ] As a macOS user, I want each Dictionary Entry to store a required term plus an optional pronunciation/context note or preferred translation mapping (supporting manual add, edit, and delete, while reserving an entry source field for future `Auto-added` entries), so that uncommon names, product terms, and jargon are spelled and translated accurately.
3. [ ] As a macOS user, I want my Dictionary Entries to be automatically injected into the Gemini prompt context across all three Session Modes (`Dictate`, `Translate`, and `Ask AI`), so that custom terms work consistently everywhere.

#### Unified Multi-Mode History Entries
1. [ ] As a macOS user, I want `Dictate`, `Translate`, and `Ask AI` sessions to all be saved as History Entries tagged with their Session Mode (and target language for `Translate`, or both question and answer for `Ask AI`), with mode filtering in the History tab, so that I can review and copy any past result from one place.
2. [ ] As a macOS user, I want failed `Translate` and `Ask AI` requests to retain their raw audio and mode metadata in a failed History Entry with Play and Retry actions, so that retrying restores the expected mode behavior (Target Insertion for `Dictate`/`Translate`, or opening the Answer Panel for `Ask AI`).

---

### Phase 2: iOS Host App & Keyboard Extension (In Progress — PR `#236`)

#### iOS Host App & Shared Core
1. [ ] As an iOS user, I want a companion Host App that shares the core Gemini API, Prompt Presets, and History Entry storage with macOS, so that I can manage prompts and review history on my iPhone.

#### iOS Keyboard Extension
1. [ ] As an iOS user, I want a custom Vriting Keyboard Extension with a prominent toggle control to start and stop a Dictation Session from any iOS text field, so that I can dictate structured text anywhere on mobile.
2. [ ] As an iOS user, I want the Keyboard Extension to coordinate audio capture via the Host App and insert the resulting Structured Output directly into the active text field, so that it works seamlessly within Apple's extension sandbox limits.

---

### Phase 3: Cross-Platform Sync & Desktop/Mobile Expansion (Planned)

#### Cloud Sync & Public Distribution
1. [ ] As a cross-platform user, I want my History Entries, Prompt Presets, and Dictionary Entries to sync across macOS, iOS, Windows, and Android via a cloud backend (Supabase), so that my data follows me across all devices.
2. [ ] As a product maintainer, I want to route Gemini API requests through a lightweight backend proxy (e.g., Cloudflare Worker) before public distribution, so that API keys are never embedded in distributed client binaries.

#### Windows & Android Clients
1. [ ] As a Windows user, I want a native system-tray app with global hotkeys, floating overlay, and cursor insertion, so that I have the same desktop experience on Windows.
2. [ ] As an Android user, I want a native Android app and IME (`InputMethodService`) for voice-to-structured-text dictation, so that I can use Vriting across all mobile platforms.

## Implementation Decisions

- **Workspace & Module Boundaries (`CoreKit` + Platform Targets)**:
  - `CoreKit` (Swift Package) encapsulates platform-agnostic domain models (`SessionMode`, `TranslationTargetLanguage`, `PromptPreset`, `DictionaryEntry`, `HistoryEntry`, `UserPreferences`), the Gemini Multimodal Interactions API client, mode-aware prompt assembly, audio recording abstraction, multi-shortcut matching, and the SwiftData storage repository protocol.
  - `VritingMac` depends on `CoreKit` and implements macOS-specific system integrations: Menu Bar (`NSStatusItem` / `MenuBarExtra`), multi-shortcut global `CGEventTap` matching (`Fn`, `Fn + Shift`, `Fn + Space`, plus custom shortcuts and `Esc`), non-activating `NSPanel` for the **Pill Overlay**, floating resizable/draggable `NSPanel` for the **Answer Panel** with Markdown rendering, and **Target Insertion** (`AXUIElement` focus detection + `NSPasteboard` + `CGEvent` `Cmd+V`).
- **Multi-Mode Hotkey Matching (`GlobalShortcutMatcher`)**:
  - Extend `GlobalShortcutMatcher` from a single shortcut to a three-mode shortcut configuration (`dictate`, `translate`, `askAI`) supporting modifier-only chords (`Fn` alone vs `Fn + Shift` press/release without triggering `Fn` alone) and modifier+key chords (`Fn + Space`).
  - While a Dictation Session is actively recording in any mode, pressing the same mode's shortcut OR pressing `Fn` alone cleanly emits a stop/submit action for the current Session Mode; `Esc` cancels.
- **Mode-Aware Prompt Assembly & Gemini Interactions API**:
  - **`Dictate`**: Assembles Active Prompt + Dictionary context + explicit no-translation directive preserving bilingual/mixed speech (with Traditional Chinese script guidance for Chinese).
  - **`Translate`**: Assembles Translation Target Language + Dictionary context + translation-only directive returning clean target-language text ready for Target Insertion.
  - **`Ask AI`**: Single Gemini Interactions API call sending the audio + Dictionary context + `google_search` tool enabled, instructing the model to emit a structured response containing both the recognized spoken question and the Markdown answer (with graceful fallback to full-text answer + `"Voice Question"` label if delimiters are missing).
- **Storage Schema Evolution (Backward-Compatible SwiftData)**:
  - Add `StoredDictionaryEntry` (`id`, `term`, `note`, `source`, `createdAt`, `updatedAt`) to the SwiftData schema and `VritingStorageRepository`.
  - Extend `StoredHistoryEntry` with optional/defaulted `sessionModeRaw` (`"dictate"` default for existing Phase 1 entries), `translationTargetLanguageRaw`, and `askAIQuestion` so existing local databases migrate smoothly without data loss.
  - Extend `UserPreferences` with `translationTargetLanguage`, `translateShortcut`, and `askAIShortcut` (keeping backward-compatible `Codable` decoding via `decodeIfPresent`).
- **API Key Injection & Migration Path (per ADR 0001)**:
  - Continue reading `GEMINI_API_KEY` injected at build time from gitignored `Secrets.xcconfig`.

## Testing Decisions

- **Public Seam Testing Philosophy**: Tests verify observable behavior through `CoreKit` public interfaces and protocol boundaries; network calls are stubbed at the `URLProtocol` boundary and system hotkey/pasteboard/accessibility/panel interactions are abstracted behind protocols.
- **Test Layers**:
  - **Multi-Mode Hotkey Matcher (`CoreKitTests`)**: Verify standalone `Fn` (`Dictate`), `Fn + Shift` (`Translate`), `Fn + Space` (`Ask AI`), no cross-fire between `Fn` and `Fn + Shift` / `Fn + Space`, stopping any active session via same shortcut or standalone `Fn`, `Esc` cancellation, and custom shortcut overrides.
  - **Mode-Aware Prompt Assembly, Ask AI Parsing & Dictionary Injection (`CoreKitTests`)**: Verify `Dictate` preserves mixed-language speech without translating, `Translate` targets the selected Translation Target Language, `Ask AI` includes `google_search` tool in the Interactions API JSON payload and parses Question + Markdown Answer (including malformed-delimiter fallback), and `DictionaryEntry` items are injected across all three modes.
  - **Session Coordinator & Storage Migration (`CoreKitTests`)**: Verify `Ask AI` skips Target Insertion and emits an Answer Panel payload while saving a tagged History Entry; verify `Translate` uses Target Insertion; verify failed `Translate`/`Ask AI` entries retain mode metadata and retry with the original mode; verify `DictionaryEntry` CRUD/search and backward-compatible `UserPreferences`/`HistoryEntry` decoding.
  - **macOS UI & Floating Panels (`VritingMacTests`)**: Verify `PillOverlayPanel` renders mode-specific top capsules + `✕`/`✓` controls without stealing focus, `AnswerPanel` renders question/Markdown answer with copy controls and stays floating without auto-dismissing on focus loss, and main window renders `History` / `Dictionary` / `Settings` tabs cleanly.

## Out of Scope

- Automatic `Auto-added` dictionary learning from History edits (UI filter pill and data `source` field are prepared in Phase 1.5; automatic extraction logic is deferred).
- Multi-turn follow-up chat inside the Answer Panel (Phase 1.5 delivers single-turn voice Q&A).
- Push-to-Talk (hold-to-speak) gesture mode (Phase 1.5 uses consistent Toggle gestures across all three shortcuts).
- Porting `Translate`, `Ask AI`, and `Dictionary` UI to iOS (Phase 1.5 targets macOS + shared `CoreKit`; iOS UI adoption follows after Phase 2 merges).
- Cloud sync (Supabase), Windows/Android clients, and Cloudflare Worker API proxy (Phase 3).

## Further Notes

- Canonical domain terms are maintained in [GLOSSARY.md](../GLOSSARY.md).
- Architecture and API key security trade-offs are documented in [ADR 0001: Native Architecture and API Key Strategy](./adr/0001-native-architecture-and-api-key-strategy.md).
- Next step after reviewing this updated PRD: run `/to-spec` to publish the Phase 1.5 macOS Multi-Mode & Dictionary Spec Issue under label `app-005`.
