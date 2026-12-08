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
