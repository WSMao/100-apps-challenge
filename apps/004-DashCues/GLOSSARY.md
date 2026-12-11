# DashCues

A macOS menu-bar cheatsheet app that keeps per-application reference sheets (keyboard shortcuts and key-value notes) within quick reach.

## Language

### Content

**App**:
An application whose reference content DashCues keeps; it owns several Sheets and can be pinned to the top of the App list. Written 「App」 in prose, `ShortcutApplication` in code.
_Avoid_: Application (in prose), program, software

**Sheet**:
A named page of reference content belonging to one App, either a shortcuts Sheet or a key-value Sheet.
_Avoid_: Cheatsheet, page, table

**Sheet Tab (Tab)**:
The label used to switch between an App's Sheets. A Tab is a way to reach a Sheet, not another word for the Sheet itself.
_Avoid_: Using Tab to mean the Sheet's content

**Item (項目)**:
One record of a Sheet: in a shortcuts Sheet a shortcut name plus its Shortcut; in a key-value Sheet a key plus its value (and any 標籤). The umbrella word for what is searched, browsed, copied and pinned.
_Avoid_: Entry, row, record, pair

**Shortcut (快捷鍵)**:
The key combination of an Item in a shortcuts Sheet, such as ⇧⌘K.
_Avoid_: Hotkey (that is the global key that opens the Panel), keybinding

**標籤 (tag)**:
A user-defined name attached to an Item to classify it; tags are drawn from one pool shared across the whole App. User-facing text always says 「標籤」; in code the term is `tag` (`tags`, `showsTagColumn`, `tagWidth`, ...).
_Avoid_: Label (in code or prose), category, group

**Sort (排序)**:
Arranging a Sheet's Items for viewing, including grouping them by 標籤, without changing the stored data. The UI says 「排序」 (never the English word "Sort").
_Avoid_: Order, filter, group by

### The two places you work

**Panel (面板)**:
The large, search-first panel opened from the status-bar icon or the global hotkey; it finds and takes content (browse, search, copy, pin) but never edits it. It keeps its own 面板設定 separate from each Sheet's stored settings. In code `MenuPanel`.
_Avoid_: Dashboard (it suggests a read-only status view, and once meant the Editor), menu panel, popover (the retired fixed-size predecessor), dropdown

**Editor (編輯器)**:
The window opened by `/window` or by double-clicking the status-bar icon, where Apps, Sheets and Items are created, edited, sorted and backed up. In code `DashboardView` (the name predates this vocabulary and is a candidate to rename `EditorView`).
_Avoid_: Main window, Dashboard (retired; it once named this window in code)

**面板設定 (panel settings)**:
The Panel's own display preferences (sort, view, theme), shared by its content and by pinned windows and never written back to a Sheet. In code `PanelSettings`.
_Avoid_: Sheet settings (those belong to the Editor)

**主題 (theme)**:
The Panel's appearance: follow the system, light, or dark. Chosen with `/settings`.
_Avoid_: Skin, color mode

### Searching in the Panel

**Filter chip (篩選 chip)**:
One scoping step shown inside the Panel's search box, written `[App]`, `[Sheet]` or `["keyword"]`; chips narrow results from the outside in (at most one App, one Sheet, any number of keywords). Added by selecting an App, confirming a Sheet Tab with Enter, or committing typed text; removed innermost-first with Backspace. UI term for filtering is 「篩選」; in code `FilterChip` / `PanelFilterState`.
_Avoid_: Token, tag (a 標籤 classifies an Item, a chip scopes a search), facet

**指令 (slash command)**:
An action typed into the Panel's search box by entering `/` on empty pending text (`/window`, `/apps`, `/sort`, `/view`, `/settings`, `/pin`). Distinct from a filter: it acts on the current view instead of scoping it.
_Avoid_: Command palette, macro

**釘選視窗 (pinned window)**:
A floating, read-only window that keeps one Filter's content on screen and re-filters live as data changes. Not to be confused with a pinned App (an App kept at the top of the App list).
_Avoid_: Pinned map, popover window
