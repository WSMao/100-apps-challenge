import Foundation

enum PanelGridDirection {
    case up, down, left, right
}

/// Column-major grid: items fill the first column top to bottom, then the next column.
/// Pure helper for arrow-key navigation inside the panel's content area.
struct PanelGrid: Equatable {
    let itemCount: Int
    let rows: Int
    let usedColumns: Int

    init(itemCount: Int, columns: Int) {
        let count = max(itemCount, 0)
        let cols = max(columns, 1)
        self.itemCount = count
        rows = count == 0 ? 0 : (count + cols - 1) / cols
        usedColumns = count == 0 ? 0 : (count + rows - 1) / rows
    }

    func position(of index: Int) -> (column: Int, row: Int) {
        rows == 0 ? (0, 0) : (index / rows, index % rows)
    }

    func items(inColumn column: Int) -> [Int] {
        guard rows > 0, column >= 0, column < usedColumns else { return [] }
        return Array((column * rows)..<min((column + 1) * rows, itemCount))
    }

    /// The index reached by pressing an arrow key, `index` itself at an edge, or nil for `.up` on the top row
    /// (so the caller can hand focus back to the search field).
    func move(from index: Int, _ direction: PanelGridDirection) -> Int? {
        guard itemCount > 0 else { return index }
        let index = min(max(index, 0), itemCount - 1)
        let (column, row) = position(of: index)
        switch direction {
        case .up:
            return row > 0 ? index - 1 : nil
        case .down:
            return row + 1 < rows && index + 1 < itemCount ? index + 1 : index
        case .left:
            return column > 0 ? (column - 1) * rows + row : index
        case .right:
            return column + 1 < usedColumns ? min((column + 1) * rows + row, itemCount - 1) : index
        }
    }
}
