import CoreKit
import SwiftUI

public struct DictionaryView: View {
    @ObservedObject private var appModel: VritingAppModel
    @State private var isPresentingNewEntrySheet = false
    @State private var editingEntry: DictionaryEntry?

    public init(appModel: VritingAppModel) {
        self.appModel = appModel
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            searchAndAddBar
            sourceFilterControl

            if appModel.filteredDictionaryEntries.isEmpty {
                emptyState
            } else {
                ScrollView {
                    VStack(spacing: 0) {
                        ForEach(Array(appModel.filteredDictionaryEntries.enumerated()), id: \.element.id) { index, entry in
                            DictionaryEntryRowView(
                                entry: entry,
                                onEdit: { editingEntry = entry },
                                onDelete: { appModel.deleteDictionaryEntry(id: entry.id) }
                            )
                            if index < appModel.filteredDictionaryEntries.count - 1 {
                                Divider()
                            }
                        }
                    }
                    .background(
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .fill(Color(nsColor: .controlBackgroundColor))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .strokeBorder(Color.secondary.opacity(0.18), lineWidth: 1)
                    )
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                .accessibilityIdentifier("dictionary-entries-list")
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .sheet(isPresented: $isPresentingNewEntrySheet) {
            DictionaryEntryEditorSheet(existingEntry: nil) { term, note in
                _ = try appModel.saveDictionaryEntry(id: nil, term: term, note: note, source: .manual)
            }
        }
        .sheet(item: $editingEntry) { entry in
            DictionaryEntryEditorSheet(existingEntry: entry) { term, note in
                _ = try appModel.saveDictionaryEntry(id: entry.id, term: term, note: note, source: entry.source)
            }
        }
    }

    private var searchAndAddBar: some View {
        HStack(spacing: 8) {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(.secondary)
                    .font(.caption)
                TextField("Search terms or notes...", text: $appModel.dictionarySearchQuery)
                    .textFieldStyle(.plain)
                    .accessibilityIdentifier("dictionary-search-field")
                if !appModel.dictionarySearchQuery.isEmpty {
                    Button {
                        appModel.dictionarySearchQuery = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Clear search")
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(Color(nsColor: .controlBackgroundColor))
                    .overlay(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .strokeBorder(Color.secondary.opacity(0.22), lineWidth: 1)
                    )
            )

            Button {
                isPresentingNewEntrySheet = true
            } label: {
                Text("+ New word")
                    .font(.subheadline.weight(.medium))
            }
            .buttonStyle(.borderedProminent)
            .accessibilityIdentifier("dictionary-new-word-button")
        }
    }

    private var sourceFilterControl: some View {
        HStack(spacing: 2) {
            ForEach(DictionarySourceFilter.allCases) { filter in
                let isSelected = appModel.dictionarySourceFilter == filter
                Button {
                    appModel.dictionarySourceFilter = filter
                } label: {
                    Text(filter.displayLabel)
                        .font(.caption.weight(.medium))
                        .padding(.horizontal, 11)
                        .padding(.vertical, 5)
                        .background(
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .fill(isSelected ? Color.accentColor : Color.clear)
                        )
                        .foregroundStyle(isSelected ? Color.white : Color.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("dictionary-filter-\(filter.rawValue)")
            }
        }
        .padding(3)
        .background(
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .fill(Color.secondary.opacity(0.08))
                .overlay(
                    RoundedRectangle(cornerRadius: 9, style: .continuous)
                        .strokeBorder(Color.secondary.opacity(0.18), lineWidth: 1)
                )
        )
    }

    private var emptyState: some View {
        VStack(spacing: 10) {
            Spacer()
            Image(systemName: "character.book.closed")
                .font(.system(size: 32))
                .foregroundStyle(.secondary)
            Text(appModel.dictionaryEntries.isEmpty ? "No Dictionary Entries Yet" : "No Matching Entries")
                .font(.headline)
            Text(
                appModel.dictionaryEntries.isEmpty
                    ? "Add custom domain terms, product names, or preferred translations so Gemini uses them across Dictate, Translate, and Ask AI."
                    : "Try adjusting your search query or source filter."
            )
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
            .frame(maxWidth: 400)
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color(nsColor: .controlBackgroundColor))
                .overlay(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .strokeBorder(Color.secondary.opacity(0.18), lineWidth: 1)
                )
        )
    }
}

private struct DictionaryEntryRowView: View {
    let entry: DictionaryEntry
    let onEdit: () -> Void
    let onDelete: () -> Void

    @State private var isHovered = false

    var body: some View {
        HStack(spacing: 12) {
            HStack(spacing: 10) {
                Text(entry.source.glyph)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .frame(width: 16, alignment: .center)
                    .help(entry.source.displayName)

                Text(entry.term)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.primary)
                    .lineLimit(1)

                Text(entry.normalizedNote ?? "—")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            HStack(spacing: 6) {
                Button("Edit", action: onEdit)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .accessibilityIdentifier("dictionary-entry-edit-\(entry.id.uuidString)")

                Button("Delete", role: .destructive, action: onDelete)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .tint(.red)
                    .accessibilityIdentifier("dictionary-entry-delete-\(entry.id.uuidString)")
            }
            .opacity(isHovered ? 1 : 0)
            .allowsHitTesting(isHovered)
            .animation(.easeInOut(duration: 0.14), value: isHovered)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(isHovered ? Color.primary.opacity(0.035) : Color.clear)
        .contentShape(Rectangle())
        .onHover { hovering in
            isHovered = hovering
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("dictionary-entry-\(entry.id.uuidString)")
    }
}
