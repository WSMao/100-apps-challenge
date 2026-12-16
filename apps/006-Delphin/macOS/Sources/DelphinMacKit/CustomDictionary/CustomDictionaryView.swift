import SwiftUI
import DelphinCore

/// Main Window tab for managing user-defined Custom Dictionary entries (Term/Sentence, Phonetic, Definition, Examples).
public struct CustomDictionaryView: View {
    @Bindable private var viewModel: CustomDictionaryViewModel
    @State private var editingID: UUID?
    @State private var termInput: String = ""
    @State private var phoneticInput: String = ""
    @State private var definitionInput: String = ""
    @State private var examplesInput: String = ""

    public init(viewModel: CustomDictionaryViewModel) {
        self.viewModel = viewModel
    }

    public var body: some View {
        HSplitView {
            // Left: Searchable custom entries list
            VStack(spacing: 0) {
                HStack {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(.secondary)
                    TextField("搜尋自建詞庫…", text: $viewModel.searchQuery)
                        .textFieldStyle(.plain)
                        .onChange(of: viewModel.searchQuery) { _, _ in
                            Task { await viewModel.refresh() }
                        }
                    Button {
                        clearForm()
                    } label: {
                        Image(systemName: "plus")
                    }
                    .buttonStyle(.borderless)
                    .help("新增自訂詞條")
                }
                .padding(8)
                .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 8))
                .padding(10)

                Divider()

                if viewModel.entries.isEmpty {
                    ContentUnavailableView(
                        "尚無自建詞條",
                        systemImage: "book.closed",
                        description: Text("在右側表單新增專有名詞、術語或自訂句型，查詞時將優先命中。")
                    )
                } else {
                    List(viewModel.entries) { item in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.term)
                                    .font(.headline)
                                Text(item.definition)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                            Spacer()
                            Button(role: .destructive) {
                                Task {
                                    await viewModel.deleteEntry(id: item.id)
                                    if editingID == item.id {
                                        clearForm()
                                    }
                                }
                            } label: {
                                Image(systemName: "trash")
                                    .foregroundStyle(.secondary)
                            }
                            .buttonStyle(.borderless)
                        }
                        .contentShape(Rectangle())
                        .onTapGesture {
                            loadIntoForm(item)
                        }
                    }
                }
            }
            .frame(minWidth: 260, maxWidth: 340)

            // Right: CRUD Form
            Form {
                Section(editingID == nil ? "新增自建詞條" : "編輯自建詞條") {
                    TextField("單詞／句 (Term)", text: $termInput)
                    TextField("音標 (Phonetic，選填)", text: $phoneticInput)
                    TextField("解釋 (Definition)", text: $definitionInput, axis: .vertical)
                        .lineLimit(2...5)

                    VStack(alignment: .leading, spacing: 4) {
                        Text("例句 (每行一筆，選填)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        TextEditor(text: $examplesInput)
                            .font(.body)
                            .frame(minHeight: 100)
                            .overlay(
                                RoundedRectangle(cornerRadius: 6)
                                    .stroke(Color.secondary.opacity(0.25), lineWidth: 1)
                            )
                    }
                }

                if let errorMessage = viewModel.errorMessage {
                    Text(errorMessage)
                        .font(.callout)
                        .foregroundStyle(.red)
                }

                HStack {
                    if editingID != nil {
                        Button("取消編輯") {
                            clearForm()
                        }
                    }
                    Spacer()
                    Button(editingID == nil ? "新增詞條" : "儲存變更") {
                        Task { await submitForm() }
                    }
                    .buttonStyle(.borderedProminent)
                }
            }
            .formStyle(.grouped)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .task {
            await viewModel.refresh()
        }
    }

    private func loadIntoForm(_ item: CustomDictionaryItem) {
        editingID = item.id
        termInput = item.term
        phoneticInput = item.phonetic
        definitionInput = item.definition
        examplesInput = item.examples.joined(separator: "\n")
        viewModel.clearError()
    }

    private func clearForm() {
        editingID = nil
        termInput = ""
        phoneticInput = ""
        definitionInput = ""
        examplesInput = ""
        viewModel.clearError()
    }

    private func submitForm() async {
        if let editingID {
            let updated = await viewModel.updateEntry(
                id: editingID,
                term: termInput,
                phonetic: phoneticInput,
                definition: definitionInput,
                examplesText: examplesInput
            )
            if updated != nil {
                clearForm()
            }
        } else {
            let created = await viewModel.createEntry(
                term: termInput,
                phonetic: phoneticInput,
                definition: definitionInput,
                examplesText: examplesInput
            )
            if created != nil {
                clearForm()
            }
        }
    }
}
