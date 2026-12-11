# DashCues

A macOS menu-bar cheatsheet app that keeps per-application reference sheets (keyboard shortcuts and key-value notes) within quick reach.

## Language

**Sheet**:
A named page of reference content belonging to one application, either a shortcuts sheet or a key-value sheet.
_Avoid_: Tab, cheatsheet, page, table

**Entry**:
A single row in a key-value Sheet, made of a key, a value, and zero or more tags.
_Avoid_: Item, row, record, pair

**標籤 (tag)**:
A user-defined name attached to an Entry (or shortcut) to classify it; tags are drawn from one pool shared across the whole application. User-facing text always says 「標籤」; in code the term is `tag` (`tags`, `showsTagColumn`, `tagWidth`, ...).
_Avoid_: Label (in code or prose), category, group

**Sort (排序)**:
Arranging a Sheet's Entries for viewing, including grouping them by 標籤, without changing the stored data. The UI says 「排序」 (never the English word "Sort").
_Avoid_: Order, filter, group by

**選單面板 (menu panel)**:
The large, search-first panel opened from the status-bar icon or the global hotkey; it finds and takes content (browse, search, copy, pin) but never edits it. It keeps its own display preferences (`/sort`, `/view`) separate from each Sheet's stored settings. In code `MenuPanel`.
_Avoid_: Popover (the retired fixed-size predecessor), dropdown

**Filter chip (篩選 chip)**:
One scoping step shown inside the menu panel's search box, written `[App]`, `[Sheet]` or `["keyword"]`; chips narrow results from the outside in (at most one App, one Sheet, any number of keywords). Added by selecting an App, confirming a Sheet tab with Enter, or committing typed text; removed innermost-first with Backspace. UI term for filtering is 「篩選」; in code `FilterChip` / `PanelFilterState`.
_Avoid_: Token, tag (a 標籤 classifies an Entry, a chip scopes a search), facet

**指令 (slash command)**:
An action typed into the menu panel's search box by entering `/` on empty pending text (`/window`, `/apps`, `/sort`, `/view`, `/pin`). Distinct from a filter: it acts on the current view instead of scoping it.
_Avoid_: Command palette, macro

**釘選視窗 (pinned window)**:
A floating, read-only window that keeps one Filter's content on screen and re-filters live as data changes. Not to be confused with a pinned App (an App kept at the top of the App list).
_Avoid_: Pinned map, popover window
