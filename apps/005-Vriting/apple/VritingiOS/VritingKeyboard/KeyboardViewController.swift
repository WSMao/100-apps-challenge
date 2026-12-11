import CoreKit
import SwiftUI
import UIKit

@MainActor
final class TextDocumentProxyAdapter: TextDocumentInserting {
    private let proxyProvider: () -> UITextDocumentProxy?

    init(proxyProvider: @escaping () -> UITextDocumentProxy?) {
        self.proxyProvider = proxyProvider
    }

    func insertText(_ text: String) {
        proxyProvider()?.insertText(text)
    }

    func deleteBackward() {
        proxyProvider()?.deleteBackward()
    }
}

@MainActor
final class ResponderChainURLOpener: URLOpening {
    private weak var rootResponder: UIResponder?

    init(rootResponder: UIResponder) {
        self.rootResponder = rootResponder
    }

    @discardableResult
    func open(_ url: URL) -> Bool {
        var responder: UIResponder? = rootResponder
        let modernSelector = sel_registerName("openURL:options:completionHandler:")
        let legacySelector = sel_registerName("openURL:")

        while let current = responder {
            if let application = current as? UIApplication {
                application.open(url, options: [:], completionHandler: nil)
                return true
            }
            if current.responds(to: modernSelector) {
                typealias OpenURLFunc = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, Any?) -> Void
                if let method = class_getMethodImplementation(type(of: current), modernSelector) {
                    let function = unsafeBitCast(method, to: OpenURLFunc.self)
                    function(current, modernSelector, url as NSURL, NSDictionary(), nil)
                    return true
                }
            } else if current.responds(to: legacySelector) {
                _ = current.perform(legacySelector, with: url)
                return true
            }
            responder = current.next
        }
        return false
    }
}

@MainActor
final class KeyboardAppearanceModel: ObservableObject {
    @Published var isDark: Bool = false
    @Published var showsNextKeyboardButton: Bool = true
}

final class KeyboardViewController: UIInputViewController {
    private var coordinator: KeyboardHandoffCoordinator!
    private var proxyAdapter: TextDocumentProxyAdapter!
    private let appearanceModel = KeyboardAppearanceModel()
    private var hostingController: UIHostingController<KeyboardRootView>?

    override func viewDidLoad() {
        super.viewDidLoad()

        let urlOpener = ResponderChainURLOpener(rootResponder: self)
        self.proxyAdapter = TextDocumentProxyAdapter(proxyProvider: { [weak self] in
            self?.textDocumentProxy
        })
        self.coordinator = KeyboardHandoffCoordinator(
            handoffStore: UserDefaultsAppGroupHandoffStore(appGroupIdentifier: VritingAppGroup.defaultIdentifier),
            urlOpener: urlOpener,
            hasFullAccessProvider: { [weak self] in
                self?.hasFullAccess ?? false
            }
        )

        updateAppearance()
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (controller: KeyboardViewController, _) in
            controller.updateAppearance()
        }

        let rootView = KeyboardRootView(
            coordinator: coordinator,
            appearance: appearanceModel,
            onNextKeyboard: { [weak self] in
                self?.advanceToNextInputMode()
            },
            onInsertHistory: { [weak self] summary in
                guard let self else { return }
                self.coordinator.insertHistorySummary(summary, into: self.proxyAdapter)
            },
            onSpace: { [weak self] in
                self?.proxyAdapter.insertText(" ")
            },
            onBackspace: { [weak self] in
                guard let self else { return }
                self.coordinator.deleteBackward(in: self.proxyAdapter)
            },
            onReturn: { [weak self] in
                guard let self else { return }
                self.coordinator.insertReturn(into: self.proxyAdapter)
            }
        )

        let host = UIHostingController(rootView: rootView)
        host.view.translatesAutoresizingMaskIntoConstraints = false
        host.view.backgroundColor = .clear

        addChild(host)
        view.addSubview(host.view)
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            host.view.topAnchor.constraint(equalTo: view.topAnchor),
            host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            host.view.heightAnchor.constraint(equalToConstant: 236)
        ])
        host.didMove(toParent: self)
        self.hostingController = host
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        updateAppearance()
        coordinator.startObserving(documentProxyProvider: { [weak self] in
            self?.proxyAdapter
        })
        _ = coordinator.handleKeyboardWillAppear(documentProxy: proxyAdapter)
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        coordinator.stopObserving()
    }

    override func textDidChange(_ textInput: (any UITextInput)?) {
        super.textDidChange(textInput)
        updateAppearance()
    }

    private func updateAppearance() {
        let proxyAppearance = textDocumentProxy.keyboardAppearance ?? .default
        let isDark: Bool
        switch proxyAppearance {
        case .dark:
            isDark = true
        case .light:
            isDark = false
        case .default, .alert:
            isDark = traitCollection.userInterfaceStyle == .dark
        @unknown default:
            isDark = traitCollection.userInterfaceStyle == .dark
        }
        appearanceModel.isDark = isDark
        appearanceModel.showsNextKeyboardButton = true
    }
}
