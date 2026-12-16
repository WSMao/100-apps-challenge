import SwiftUI
import DelphinCore

/// Custom Dictionary management tab for iOS 18+.
/// Supports search, add/edit sheet (term/sentence, phonetic, definition, multiple examples),
/// and swipe-to-delete.
public struct IOSCustomDictionaryView: View {
    @Bindable private var viewModel: IOSCustomDictionaryViewModel
    @State private var isPresentingAddSheet = false
    @State private var editingItem: CustomDictionaryItem?

    public init(viewModel: IOSCustomDictionaryViewModel) {
        self.viewModel = viewModel
    }

    public var body: some View {
        NavigationStack {
            Group {
                if viewModel.entries.isEmpty && !viewModel.isLoading {
                    emptyStateView
                } else {
                    List {
                        if let error = viewModel.errorMessage {
                            Section {
                                Label(error, systemImage: "exclamationmark.triangle.fill")
                                    .font(.footnote)
                                    .foregroundStyle(.red)
                            }
                        }

                        ForEach(viewModel.entries) { item in
                            Button {
                                editingItem = item
                            } label: {
                                entryRow(item)
                            }
                            .buttonStyle(.plain)
                            .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                Button(role: .destructive) {
                                    Task { await viewModel.deleteEntry(id: item.id) }
                                } label: {
                                    Label("刪除", systemImage: "trash")
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle("自建詞庫")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.large)
            #endif
            .searchable(text: $viewModel.searchQuery, prompt: "搜尋自訂詞條、釋義或例句")
            .onChange(of: viewModel.searchQuery) { _, newValue in
                Task { await viewModel.search(newValue) }
            }
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        isPresentingAddSheet = true
                    } label: {
                        Label("新增詞條", systemImage: "plus")
                    }
                }
            }
            .task {
                await viewModel.loadEntries()
            }
            .sheet(isPresented: $isPresentingAddSheet) {
                IOSCustomDictionaryEditorView(mode: .create) { term, phonetic, definition, examples in
                    await viewModel.addEntry(
                        term: term,
                        phonetic: phonetic,
                        definition: definition,
                        examples: examples
                    )
                }
            }
            .sheet(item: $editingItem) { item in
                IOSCustomDictionaryEditorView(mode: .edit(item)) { term, phonetic, definition, examples in
                    await viewModel.updateEntry(
                        id: item.id,
                        term: term,
                        phonetic: phonetic,
                        definition: definition,
                        examples: examples
                    )
                }
            }
        }
    }

    private func entryRow(_ item: CustomDictionaryItem) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(item.term)
                    .font(.headline)
                if !item.phonetic.isEmpty {
                    Text(item.phonetic)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }

            Text(item.definition)
                .font(.subheadline)
                .foregroundStyle(.primary)

            if !item.examples.isEmpty {
                Text(item.examples.first ?? "")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
        }
        .padding(.vertical, 4)
    }

    private var emptyStateView: some View {
        VStack(spacing: 12) {
            Image(systemName: "text.book.closed")
                .font(.system(size: 44))
                .foregroundStyle(.secondary)
            Text(viewModel.searchQuery.isEmpty ? "尚未建立自訂詞條" : "找不到符合條件的詞條")
                .font(.headline)
            Text("收錄專有名詞、領域術語或常用句型，查詞時會優先比對並自動同步至 macOS。")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 24)
            if viewModel.searchQuery.isEmpty {
                Button {
                    isPresentingAddSheet = true
                } label: {
                    Label("新增第一個詞條", systemImage: "plus")
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Sheet editor for creating or updating a Custom Dictionary entry (term/sentence, phonetic, definition, multiple examples).
public struct IOSCustomDictionaryEditorView: View {
    public enum Mode: Sendable {
        case create
        case edit(CustomDictionaryItem)
    }

    @Environment(\.dismiss) private var dismiss

    private let mode: Mode
    private let onSave: @MainActor (String, String, String, [String]) async -> Bool

    @State private var term: String
    @State private var phonetic: String
    @State private var definition: String
    @State private var examples: [String]
    @State private var validationError: String?

    public init(
        mode: Mode,
        onSave: @escaping @MainActor (String, String, String, [String]) async -> Bool
    ) {
        self.mode = mode
        self.onSave = onSave
        switch mode {
        case .create:
            _term = State(initialValue: "")
            _phonetic = State(initialValue: "")
            _definition = State(initialValue: "")
            _examples = State(initialValue: [""])
        case .edit(let item):
            _term = State(initialValue: item.term)
            _phonetic = State(initialValue: item.phonetic)
            _definition = State(initialValue: item.definition)
            _examples = State(initialValue: item.examples.isEmpty ? [""] : item.examples)
        }
    }

    private var navigationTitleText: String {
        switch mode {
        case .create: return "新增自訂詞條"
        case .edit: return "編輯自訂詞條"
        }
    }

    public var body: some View {
        NavigationStack {
            Form {
                if let validationError {
                    Section {
                        Text(validationError)
                            .foregroundStyle(.red)
                            .font(.footnote)
                    }
                }

                Section("詞條資訊") {
                    TextField("單詞或句子（必填）", text: $term)
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        #endif
                        .autocorrectionDisabled(true)
                    TextField("音標（選填，如 [ˈdɛlfɪn]）", text: $phonetic)
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        #endif
                        .autocorrectionDisabled(true)
                    TextField("解釋（必填）", text: $definition, axis: .vertical)
                        .lineLimit(2...5)
                }

                Section {
                    ForEach(examples.indices, id: \.self) { index in
                        HStack {
                            TextField("例句 \(index + 1)", text: $examples[index], axis: .vertical)
                                .lineLimit(1...3)
                            if examples.count > 1 {
                                Button(role: .destructive) {
                                    examples.remove(at: index)
                                } label: {
                                    Image(systemName: "minus.circle.fill")
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    Button {
                        examples.append("")
                    } label: {
                        Label("新增例句", systemImage: "plus.circle")
                    }
                } header: {
                    Text("例句（支援多筆）")
                }
            }
            .navigationTitle(navigationTitleText)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") {
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("儲存") {
                        Task { await save() }
                    }
                    .disabled(
                        term.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                        definition.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    )
                }
            }
        }
    }

    private func save() async {
        let cleanedExamples = examples
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        let succeeded = await onSave(term, phonetic, definition, cleanedExamples)
        if succeeded {
            dismiss()
        } else {
            validationError = "無法儲存詞條，請確認欄位內容或是否重複。"
        }
    }
}
