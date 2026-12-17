# 006-Delphin

Cross-platform (macOS / iOS) distraction-free English contextual lookup, local OCR reading, custom dictionary, and spaced-repetition vocabulary memory system.

## Language

### Lookup & Dictionary

**Query**:
The raw English word, phrase, or sentence submitted for lookup or translation.
_Avoid_: Search string, input text, keyword

**Lemma**:
The canonical dictionary base form of an English word after removing inflections (for example, `run` for `running` or `ran`), used as the unique identity of a Flashcard.
_Avoid_: Root word, stem, base token

**Dictionary Entry**:
A structured lookup result containing a word, its Lemma, KK phonetic notation, part-of-speech definitions in Traditional Chinese, Bilingual Examples, pronunciation source, and origin tier.
_Avoid_: Word record, dict item, result payload

**Custom Entry**:
A user-authored entry in the Custom Dictionary recording specialized jargon, acronyms, or personal phrases (term/sentence, optional phonetic, definition, and examples) that takes highest priority during lookup.
_Avoid_: Personal word, user note, custom card

**Bilingual Example**:
An authentic English usage sentence paired with its Traditional Chinese translation and audio playback.
_Avoid_: Sample sentence, example pair

**Sentence Translation**:
A Traditional Chinese translation produced when a multi-word English Query does not match a Custom Entry.
_Avoid_: Passage lookup, full-text gloss

**Spelling Suggestion**:
A ranked candidate word offered under "Did you mean..." when a Query has no exact or lemmatized match.
_Avoid_: Autocorrect, typo fix

### Capture & Reading

**Word Capture**:
The act of extracting an English word or highlighted passage and its surrounding sentence from any application without switching windows (via `Option` + Hover, Highlight + `Option`, global shortcut, Share Sheet, or clipboard).
_Avoid_: Text scraping, selection grab

**Lookup Popup**:
The lightweight, non-focus-stealing floating card displayed near the cursor with a pinned header, scrollable definitions/examples, and pinned save footer, dismissed by `Esc`, outside click, or its close button.
_Avoid_: Tooltip, popover modal, definition dialog

**OCR Text Reader**:
The movable floating window displaying locally recognized text from a screen region, where users hover with `Option` to look up single words or highlight sentences with `Option` for Sentence Translation.
_Avoid_: Screenshot overlay, OCR box

**App Blacklist**:
The user-configured set of macOS applications in which automatic hover and selection Word Capture is suppressed to prevent interruption during coding or editing.
_Avoid_: Ignore list, excluded apps

### Memory & Review

**Flashcard**:
A single Lemma-keyed study item persisted and synced across devices, holding definitions, examples, Encounter Count, accumulated Context Entries, and FSRS memory state.
_Avoid_: Vocab card, study note, word item

**Context Entry**:
An original reading sentence captured alongside its source application or URL and timestamp, appended to a Flashcard each time the word is encountered.
_Avoid_: Source quote, clipping, snippet

**Encounter Count**:
The total number of times a learner has saved or re-captured the same Lemma across reading sessions.
_Avoid_: Lookup count, frequency, hit count

**Review Grade**:
One of the four FSRS recall ratings (`Again`, `Hard`, `Good`, `Easy`) assigned during a review session to schedule the next review date.
_Avoid_: Score, difficulty button, mastery level

**Due Queue**:
The ordered set of Flashcards whose scheduled review timestamp is at or before the current time.
_Avoid_: Study list, pending deck, review backlog

### Appearance

**Theme Preference**:
The user's appearance setting choosing between **Ocean Mist** (light), **Midnight Ray** (dark), or **System Auto** (following the OS appearance).
_Avoid_: Color mode, skin, dark mode toggle
