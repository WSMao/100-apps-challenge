import LedgerCore
import SwiftUI
import UniformTypeIdentifiers

private struct CSVDocument: FileDocument {
    static let readableContentTypes = [UTType.commaSeparatedText]
    let data: Data

    init(_ ledger: Ledger) { data = Data(ledger.csv().utf8) }

    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

private struct LedgerExporter: ViewModifier {
    @Environment(AppModel.self) private var model
    @Binding var isPresented: Bool

    func body(content: Content) -> some View {
        content.fileExporter(
            isPresented: $isPresented,
            // 只在要匯出時產生，畫面每次更新不必重算整本帳。
            document: isPresented ? CSVDocument(model.ledger) : nil,
            contentType: .commaSeparatedText,
            defaultFilename: Ledger.exportFileName(on: .now)
        ) { result in
            if case .failure(let error) = result { model.errorMessage = "匯出失敗：\(error.localizedDescription)" }
        }
    }
}

extension View {
    /// 讓使用者選位置，把整本帳存成 CSV。
    func ledgerExporter(isPresented: Binding<Bool>) -> some View {
        modifier(LedgerExporter(isPresented: isPresented))
    }
}
