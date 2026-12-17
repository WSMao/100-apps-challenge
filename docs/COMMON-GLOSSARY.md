# Common Glossary

Terms that mean the same thing in every app of this monorepo. An app's own `apps/<id>/GLOSSARY.md` always takes precedence: look there first, and fall back to this file only when the app does not define the term.

## Language

### Tables and lists

**欄 (column)**:
A vertical line of cells that share one meaning, such as a Key column or a Value column. A column has a width.
_Avoid_: 列 (that is a row), field (when you mean the whole vertical line)

**列 (row)**:
A horizontal line of cells across the columns. A header row is the row of column titles.
_Avoid_: 欄 (that is a column), line

**儲存格 (cell)**:
The single place where one row and one column meet, written (row, column).
_Avoid_: Box, field, slot

**項目 (item)**:
One record of data, such as a shortcut or a Key-Value pair. In a table an item usually fills a whole row, but the row is how it is laid out and the item is the data itself.
_Avoid_: Entry, record
