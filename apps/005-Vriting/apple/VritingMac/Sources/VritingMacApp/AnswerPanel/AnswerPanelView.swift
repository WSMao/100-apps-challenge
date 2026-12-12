import AppKit
import CoreKit
import SwiftUI

public enum AnswerPanelMarkdownBlock: Equatable, Sendable {
    case heading(level: Int, text: String)
    case paragraph(String)
    case bulletItem(String)
    case numberedItem(prefix: String, text: String)
    case codeBlock(String)
}

public enum AnswerPanelMarkdownParser {
    public static func parse(_ markdown: String) -> [AnswerPanelMarkdownBlock] {
        let normalized = markdown
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
        let lines = normalized.components(separatedBy: "\n")

        var blocks: [AnswerPanelMarkdownBlock] = []
        var paragraphLines: [String] = []
        var inCodeBlock = false
        var codeLines: [String] = []

        func flushParagraph() {
            let joined = paragraphLines
                .map { $0.trimmingCharacters(in: .whitespaces) }
                .filter { !$0.isEmpty }
                .joined(separator: "\n")
            if !joined.isEmpty {
                blocks.append(.paragraph(joined))
            }
            paragraphLines.removeAll()
        }

        for rawLine in lines {
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)

            if trimmed.hasPrefix("```") {
                if inCodeBlock {
                    blocks.append(.codeBlock(codeLines.joined(separator: "\n")))
                    codeLines.removeAll()
                    inCodeBlock = false
                } else {
                    flushParagraph()
                    inCodeBlock = true
                }
                continue
            }

            if inCodeBlock {
                codeLines.append(rawLine)
                continue
            }

            if trimmed.isEmpty {
                flushParagraph()
                continue
            }

            if let heading = parseHeading(trimmed) {
                flushParagraph()
                blocks.append(heading)
                continue
            }

            if trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") {
                flushParagraph()
                let content = String(trimmed.dropFirst(2)).trimmingCharacters(in: .whitespaces)
                if !content.isEmpty {
                    blocks.append(.bulletItem(content))
                }
                continue
            }

            if let numbered = parseNumberedItem(trimmed) {
                flushParagraph()
                blocks.append(numbered)
                continue
            }

            paragraphLines.append(rawLine)
        }

        if inCodeBlock && !codeLines.isEmpty {
            blocks.append(.codeBlock(codeLines.joined(separator: "\n")))
        }
        flushParagraph()

        return blocks
    }

    private static func parseHeading(_ line: String) -> AnswerPanelMarkdownBlock? {
        var hashes = 0
        for ch in line {
            if ch == "#" { hashes += 1 } else { break }
        }
        guard (1...6).contains(hashes) else { return nil }
        let remainder = line.dropFirst(hashes)
        guard remainder.first == " " else { return nil }
        let title = remainder.trimmingCharacters(in: .whitespaces)
        guard !title.isEmpty else { return nil }
        return .heading(level: hashes, text: title)
    }

    private static func parseNumberedItem(_ line: String) -> AnswerPanelMarkdownBlock? {
        var digits = ""
        var index = line.startIndex
        while index < line.endIndex, line[index].isNumber {
            digits.append(line[index])
            index = line.index(after: index)
        }
        guard !digits.isEmpty, index < line.endIndex, line[index] == "." else { return nil }
        let afterDot = line.index(after: index)
        guard afterDot < line.endIndex, line[afterDot] == " " else { return nil }
        let content = line[line.index(after: afterDot)...].trimmingCharacters(in: .whitespaces)
        guard !content.isEmpty else { return nil }
        return .numberedItem(prefix: "\(digits).", text: content)
    }
}

public struct AnswerPanelView: View {
    @ObservedObject private var appModel: VritingAppModel
    @State private var copiedQuestion = false
    @State private var copiedAnswer = false
    @State private var questionCopyResetTask: Task<Void, Never>?
    @State private var answerCopyResetTask: Task<Void, Never>?

    private let emeraldColor = Color(red: 52 / 255, green: 211 / 255, blue: 153 / 255)
    private let panelFill = Color(red: 22 / 255, green: 24 / 255, blue: 31 / 255).opacity(0.92)
    private let bodyTextColor = Color(red: 226 / 255, green: 232 / 255, blue: 240 / 255)

    public init(appModel: VritingAppModel) {
        self.appModel = appModel
    }

    public var body: some View {
        let result = appModel.activeAnswerPanelResult ?? AskAIResult(question: "Ask AI", answer: "")

        VStack(spacing: 0) {
            headerSection(question: result.question)

            Divider()
                .overlay(Color.white.opacity(0.10))

            bodySection(markdown: result.answer)

            Divider()
                .overlay(Color.white.opacity(0.10))

            footerSection
        }
        .frame(
            minWidth: AnswerPanelLayout.minimumSize.width,
            minHeight: AnswerPanelLayout.minimumSize.height
        )
        .background(
            ZStack {
                AnswerPanelVisualEffectView()
                panelFill
            }
        )
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(Color.white.opacity(0.12), lineWidth: 1)
        )
        .preferredColorScheme(.dark)
        .onDisappear {
            questionCopyResetTask?.cancel()
            answerCopyResetTask?.cancel()
        }
    }

    private func headerSection(question: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    Text("✦ Ask AI")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(emeraldColor)
                    Text("•")
                        .font(.system(size: 11))
                        .foregroundStyle(Color.white.opacity(0.30))
                    Text("Google Search")
                        .font(.system(size: 11, weight: .regular))
                        .foregroundStyle(Color.white.opacity(0.55))
                }

                Text(question)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(.white)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
                    .accessibilityIdentifier("answer-panel-question")
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            HStack(spacing: 6) {
                Button {
                    appModel.copyAskAIQuestion()
                    flashQuestionCopy()
                } label: {
                    Image(systemName: copiedQuestion ? "checkmark" : "doc.on.doc")
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(copiedQuestion ? emeraldColor : bodyTextColor)
                        .frame(width: 26, height: 24)
                        .background(
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .fill(Color.white.opacity(0.08))
                        )
                }
                .buttonStyle(.plain)
                .help("Copy Question")
                .accessibilityIdentifier("answer-panel-copy-question")

                Button {
                    appModel.dismissAnswerPanel()
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(bodyTextColor)
                        .frame(width: 26, height: 24)
                        .background(
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .fill(Color.white.opacity(0.08))
                        )
                }
                .buttonStyle(.plain)
                .help("Close (Esc)")
                .accessibilityIdentifier("answer-panel-close")
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private func bodySection(markdown: String) -> some View {
        let blocks = AnswerPanelMarkdownParser.parse(markdown)

        return ScrollView(.vertical, showsIndicators: true) {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                    markdownBlockView(block)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .textSelection(.enabled)
        .accessibilityIdentifier("answer-panel-body")
    }

    @ViewBuilder
    private func markdownBlockView(_ block: AnswerPanelMarkdownBlock) -> some View {
        switch block {
        case let .heading(level, text):
            inlineMarkdownText(text)
                .font(.system(size: level <= 2 ? 14.5 : 13.5, weight: .semibold))
                .foregroundStyle(.white)
                .padding(.top, 2)

        case let .paragraph(text):
            inlineMarkdownText(text)
                .font(.system(size: 13))
                .foregroundStyle(bodyTextColor)
                .lineSpacing(3)

        case let .bulletItem(text):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("•")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(emeraldColor.opacity(0.85))
                inlineMarkdownText(text)
                    .font(.system(size: 13))
                    .foregroundStyle(bodyTextColor)
                    .lineSpacing(3)
            }
            .padding(.leading, 4)

        case let .numberedItem(prefix, text):
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(prefix)
                    .font(.system(size: 12.5, weight: .semibold))
                    .foregroundStyle(Color.white.opacity(0.65))
                inlineMarkdownText(text)
                    .font(.system(size: 13))
                    .foregroundStyle(bodyTextColor)
                    .lineSpacing(3)
            }
            .padding(.leading, 4)

        case let .codeBlock(code):
            ScrollView(.horizontal, showsIndicators: false) {
                Text(code)
                    .font(.system(size: 12, design: .monospaced))
                    .foregroundStyle(Color(red: 226 / 255, green: 232 / 255, blue: 240 / 255))
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(Color.black.opacity(0.32))
                    .overlay(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .strokeBorder(Color.white.opacity(0.08), lineWidth: 1)
                    )
            )
        }
    }

    private func inlineMarkdownText(_ source: String) -> Text {
        let options = AttributedString.MarkdownParsingOptions(
            interpretedSyntax: .inlineOnlyPreservingWhitespace
        )
        if let attributed = try? AttributedString(markdown: source, options: options) {
            return Text(attributed)
        }
        return Text(source)
    }

    private var footerSection: some View {
        HStack {
            Text("Esc 關閉 • \(appModel.preferences.askAIShortcut.displayLabel) 提問新問題")
                .font(.system(size: 12))
                .foregroundStyle(Color.white.opacity(0.45))

            Spacer()

            Button {
                appModel.copyAskAIAnswer()
                flashAnswerCopy()
            } label: {
                Text(copiedAnswer ? "✓ Copied" : "Copy Answer")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(copiedAnswer ? emeraldColor : bodyTextColor)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(
                        RoundedRectangle(cornerRadius: 6, style: .continuous)
                            .fill(Color.white.opacity(0.08))
                    )
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("answer-panel-copy-answer")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 9)
        .background(Color.white.opacity(0.04))
    }

    private func flashQuestionCopy() {
        copiedQuestion = true
        questionCopyResetTask?.cancel()
        questionCopyResetTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            guard !Task.isCancelled else { return }
            copiedQuestion = false
        }
    }

    private func flashAnswerCopy() {
        copiedAnswer = true
        answerCopyResetTask?.cancel()
        answerCopyResetTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            guard !Task.isCancelled else { return }
            copiedAnswer = false
        }
    }
}

private struct AnswerPanelVisualEffectView: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
        let view = NSVisualEffectView()
        view.material = .hudWindow
        view.blendingMode = .behindWindow
        view.state = .active
        view.appearance = NSAppearance(named: .darkAqua)
        return view
    }

    func updateNSView(_ nsView: NSVisualEffectView, context: Context) {}
}
