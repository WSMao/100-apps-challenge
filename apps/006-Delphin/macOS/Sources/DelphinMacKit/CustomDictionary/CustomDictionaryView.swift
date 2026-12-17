import SwiftUI
import DelphinCore

/// Main Window tab for managing user-defined Custom Dictionary entries (Term/Sentence, Phonetic, Definition, Examples).
/// Matches Screen 3 of `delphin-ui-concepts.html` (Split-pane: left search + elevated cards, right quick-add form).
public struct CustomDictionaryView: View {
    @Environment(\.delphinPalette) private var palette
    @Bindable private var viewModel: CustomDictionaryViewModel

    @State private var editingID: UUID?
    @State private var termInput: String = ""
    @State private var phoneticInput: String = ""
    @State private var definitionInput: String = ""
    @State private var examplesInput: String = ""
    @State private var feedbackMessage: String?

    public init(viewModel: CustomDictionaryViewModel) {
        self.viewModel = viewModel
    }

    public var body: some View {
        HStack(spacing: 0) {
            // Left Pane: Search + Elevated Entry Cards
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .top, spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("自建詞庫（優先比對）")
                            .font(.title3.bold())
                            .foregroundStyle(palette.primaryText)
                        Text("收錄領域專有名詞、公司縮寫與自訂片語，查詞時置頂顯示")
                            .font(.caption)
                            .foregroundStyle(palette.subtleText)
                    }
                    Spacer()
                    Text("\(viewModel.entries.count) 筆")
                        .font(.caption.monospacedDigit().weight(.semibold))
                        .foregroundStyle(palette.accent)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4)
                        .background(palette.accentSoft, in: Capsule())
                }

                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.caption)
                        .foregroundStyle(palette.subtleText)
                    TextField("搜尋專有名詞、釋義或例句…", text: $viewModel.searchQuery)
                        .textFieldStyle(.plain)
                        .font(.callout)
                        .foregroundStyle(palette.primaryText)
                        .onChange(of: viewModel.searchQuery) { _, _ in
                            Task { await viewModel.refresh() }
                        }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(palette.elevatedBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .strokeBorder(palette.border, lineWidth: 1)
                )

                if viewModel.entries.isEmpty {
                    Spacer()
                    VStack(spacing: 8) {
                        Image(systemName: "book.closed")
                            .font(.title)
                            .foregroundStyle(palette.subtleText)
                        Text("尚無自建詞條")
                            .font(.headline)
                            .foregroundStyle(palette.primaryText)
                        Text("在右側表單新增專有名詞、術語或自訂句型，查詞時將優先命中。")
                            .font(.caption)
                            .foregroundStyle(palette.subtleText)
                            .multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity)
                    Spacer()
                } else {
                    ScrollView {
                        LazyVStack(spacing: 10) {
                            ForEach(viewModel.entries) { item in
                                entryCard(item)
                            }
                        }
                        .padding(.trailing, 2)
                    }
                }
            }
            .padding(20)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(palette.cardBackground)

            Rectangle()
                .fill(palette.border)
                .frame(width: 1)

            // Right Pane: Quick Add / Edit Form
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Text(editingID == nil ? "＋ 新增自建詞條" : "✎ 編輯自建詞條")
                            .font(.headline.bold())
                            .foregroundStyle(palette.primaryText)
                        Spacer()
                        if editingID != nil {
                            Button("取消") {
                                clearForm()
                            }
                            .buttonStyle(.plain)
                            .font(.caption.weight(.medium))
                            .foregroundStyle(palette.subtleText)
                        }
                    }

                    formField(label: "單詞 / 句子 *") {
                        TextField("例：Zero-Config / CloudKit", text: $termInput)
                            .textFieldStyle(.plain)
                            .font(.callout)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(palette.border, lineWidth: 1))
                    }

                    formField(label: "音標（選填）") {
                        TextField("例：[ˋzɪro kənˋfɪg]", text: $phoneticInput)
                            .textFieldStyle(.plain)
                            .font(.callout.monospaced())
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(palette.border, lineWidth: 1))
                    }

                    formField(label: "解釋 *") {
                        TextField("輸入你的專屬繁中解釋或技術含意…", text: $definitionInput, axis: .vertical)
                            .textFieldStyle(.plain)
                            .font(.callout)
                            .lineLimit(2...5)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(palette.border, lineWidth: 1))
                    }

                    formField(label: "例句（一行一句）") {
                        TextEditor(text: $examplesInput)
                            .font(.callout)
                            .scrollContentBackground(.hidden)
                            .padding(6)
                            .frame(minHeight: 84)
                            .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(palette.border, lineWidth: 1))
                    }

                    Button {
                        Task { await submitForm() }
                    } label: {
                        Text(editingID == nil ? "儲存至自建詞庫並同步 iCloud" : "儲存變更並同步 iCloud")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.accentForeground)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(palette.accent, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                    }
                    .buttonStyle(.plain)

                    if let errorMessage = viewModel.errorMessage {
                        Text(errorMessage)
                            .font(.caption)
                            .foregroundStyle(palette.ratingAgainForeground)
                    } else if let feedbackMessage {
                        Text(feedbackMessage)
                            .font(.caption)
                            .foregroundStyle(palette.accent)
                    }
                }
                .padding(20)
            }
            .frame(width: 300)
            .frame(maxHeight: .infinity)
            .background(palette.sidebarBackground)
        }
        .task {
            await viewModel.refresh()
        }
    }

    private func entryCard(_ item: CustomDictionaryItem) -> some View {
        let isEditing = editingID == item.id
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(item.term)
                    .font(.subheadline.bold())
                    .foregroundStyle(palette.primaryText)

                if !item.phonetic.isEmpty {
                    Text(item.phonetic)
                        .font(.caption.monospaced())
                        .foregroundStyle(palette.subtleText)
                }

                Spacer()

                Button {
                    Task {
                        await viewModel.deleteEntry(id: item.id)
                        if editingID == item.id {
                            clearForm()
                        }
                    }
                } label: {
                    Text("刪除")
                        .font(.caption)
                        .foregroundStyle(palette.subtleText)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                }
                .buttonStyle(.plain)
            }

            Text(item.definition)
                .font(.caption)
                .foregroundStyle(palette.secondaryText)
                .fixedSize(horizontal: false, vertical: true)

            if let firstExample = item.examples.first, !firstExample.isEmpty {
                Text("「\(firstExample)」")
                    .font(.caption2)
                    .italic()
                    .foregroundStyle(palette.subtleText)
                    .lineLimit(2)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(palette.elevatedBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(isEditing ? palette.accent : palette.border, lineWidth: isEditing ? 1.5 : 1)
        )
        .contentShape(Rectangle())
        .onTapGesture {
            loadIntoForm(item)
        }
    }

    private func formField<Content: View>(label: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(label)
                .font(.caption.weight(.medium))
                .foregroundStyle(palette.secondaryText)
            content()
        }
    }

    private func loadIntoForm(_ item: CustomDictionaryItem) {
        editingID = item.id
        termInput = item.term
        phoneticInput = item.phonetic
        definitionInput = item.definition
        examplesInput = item.examples.joined(separator: "\n")
        feedbackMessage = nil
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
        let submittedTerm = termInput.trimmingCharacters(in: .whitespacesAndNewlines)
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
                feedbackMessage = "✓ 已更新「\(submittedTerm)」並同步！"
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
                feedbackMessage = "✓ 已新增「\(submittedTerm)」至自建詞庫！"
            }
        }
    }
}
