import AppKit
import WebKit

/// The page. A mouse wheel that was set to zoom can send single steps instead of a whole gesture. WebKit
/// ignores those, so the page gets them as what it makes of a gesture: a wheel event with Control.
final class Page: WKWebView {
  override func magnify(with event: NSEvent) {
    guard event.phase.isEmpty else { return super.magnify(with: event) }
    let place = convert(event.locationInWindow, from: nil)
    evaluateJavaScript(
      "document.elementFromPoint(\(place.x), \(place.y))?.dispatchEvent(new WheelEvent('wheel', { deltaY: \(-100 * event.magnification), clientX: \(place.x), clientY: \(place.y), ctrlKey: true, bubbles: true, cancelable: true }))")
  }
}

/// The Mac app: starts the local service, shows its page in a window, and stops it on quitting.
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate {
  private let service = Process()
  private var address: URL?
  private var errors = ""
  private var quitting = false
  private var window: NSWindow!
  private var page: WKWebView!
  private let waiting = NSTextField(labelWithString: "AnyMedia 啟動中…")

  func applicationDidFinishLaunching(_: Notification) {
    NSApp.mainMenu = menu()
    openWindow()
    startService()
  }

  // MARK: The service

  private func startService() {
    let project = Bundle.main.object(forInfoDictionaryKey: "AnyMediaProject") as? String ?? ""
    let script = project + "/macos/start-service.sh"
    guard FileManager.default.fileExists(atPath: script) else {
      return stop(saying: "找不到 AnyMedia 的程式資料夾：\n\(project)\n\n如果搬動過它，請在新位置執行 pnpm app 重新安裝。")
    }
    let output = Pipe(), problems = Pipe()
    service.executableURL = URL(fileURLWithPath: "/bin/zsh")
    service.arguments = [script]
    service.standardOutput = output
    service.standardError = problems
    output.fileHandleForReading.readabilityHandler = { handle in
      let text = String(decoding: handle.availableData, as: UTF8.self)
      if text.isEmpty { handle.readabilityHandler = nil }
      Task { @MainActor in self.read(text) }
    }
    problems.fileHandleForReading.readabilityHandler = { handle in
      let text = String(decoding: handle.availableData, as: UTF8.self)
      if text.isEmpty { handle.readabilityHandler = nil }
      Task { @MainActor in self.errors = String((self.errors + text).suffix(1500)) }
    }
    service.terminationHandler = { ended in
      let status = ended.terminationStatus
      // A moment for the last of its messages to arrive.
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.serviceEnded(status) }
    }
    do { try service.run() } catch { stop(saying: error.localizedDescription) }
  }

  private func read(_ text: String) {
    guard address == nil, let found = text.range(of: #"http://127\.0\.0\.1:\d+"#, options: .regularExpression) else { return }
    address = URL(string: String(text[found]))
    waiting.isHidden = true
    page.isHidden = false
    page.load(URLRequest(url: address!))
  }

  private func serviceEnded(_ status: Int32) {
    // 0 after giving an address: the service was already running, and stays.
    if quitting || (status == 0 && address != nil) { return }
    let inUse = errors.contains("EADDRINUSE") ? "連接埠已被其他程式使用，可在 .env 改用別的 ANYMEDIA_PORT。\n\n" : ""
    stop(saying: inUse + errors)
  }

  private func stop(saying reason: String) {
    let alert = NSAlert()
    alert.alertStyle = .critical
    alert.messageText = "AnyMedia 無法執行"
    alert.informativeText = reason
    alert.runModal()
    quitting = true
    NSApp.terminate(nil)
  }

  // MARK: Quitting

  func applicationShouldTerminateAfterLastWindowClosed(_: NSApplication) -> Bool { false }

  /// Closing the window quits, unless downloads are left to finish; then the Dock icon brings it back.
  func windowWillClose(_: Notification) {
    Task {
      if let address, await hasUnfinishedDownloads(address) { return }
      // Not from inside this task: terminating waits for another one, which could not start before this one ends.
      NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0, inModes: [.common])
    }
  }

  func applicationShouldTerminate(_: NSApplication) -> NSApplication.TerminateReply {
    guard !quitting, service.isRunning, let address else { return .terminateNow }
    Task {
      let leave = await !hasUnfinishedDownloads(address) || confirmsQuitting()
      NSApp.reply(toApplicationShouldTerminate: leave)
    }
    return .terminateLater
  }

  private func hasUnfinishedDownloads(_ address: URL) async -> Bool {
    struct List: Decodable {
      struct Item: Decodable { let status: String }
      let downloads: [Item]
    }
    var request = URLRequest(url: address.appending(path: "api/downloads"))
    request.timeoutInterval = 2
    guard let (data, _) = try? await URLSession.shared.data(for: request),
      let list = try? JSONDecoder().decode(List.self, from: data)
    else { return false }
    return list.downloads.contains { ["queued", "downloading"].contains($0.status) }
  }

  private func confirmsQuitting() -> Bool {
    let alert = NSAlert()
    alert.messageText = "還有下載沒完成"
    alert.informativeText = "結束 AnyMedia 會停止下載。只關閉視窗的話，下載會繼續。"
    alert.addButton(withTitle: "繼續下載")
    alert.addButton(withTitle: "結束")
    return alert.runModal() == .alertSecondButtonReturn
  }

  func applicationWillTerminate(_: Notification) {
    quitting = true
    guard service.isRunning else { return }
    // It stops its downloads and removes their partial files before it ends.
    service.terminate()
    let deadline = Date().addingTimeInterval(5)
    while service.isRunning, Date() < deadline { usleep(50_000) }
  }

  // MARK: The window

  private func openWindow() {
    let settings = WKWebViewConfiguration()
    settings.preferences.isElementFullscreenEnabled = true
    // Pointing at the timeline shows a picture of a video that was not played yet.
    settings.mediaTypesRequiringUserActionForPlayback = []
    page = Page(frame: .zero, configuration: settings)
    page.uiDelegate = self
    page.navigationDelegate = self
    page.isHidden = true
    page.underPageBackgroundColor = NSColor(red: 0x1B / 255, green: 0x2A / 255, blue: 0x33 / 255, alpha: 1)
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1240, height: 860),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "AnyMedia"
    window.appearance = NSAppearance(named: .darkAqua)
    window.isReleasedWhenClosed = false
    window.delegate = self
    window.contentMinSize = NSSize(width: 420, height: 480)
    let content = window.contentView!
    page.frame = content.bounds
    page.autoresizingMask = [.width, .height]
    content.addSubview(page)
    waiting.translatesAutoresizingMaskIntoConstraints = false
    content.addSubview(waiting)
    NSLayoutConstraint.activate([
      waiting.centerXAnchor.constraint(equalTo: content.centerXAnchor),
      waiting.centerYAnchor.constraint(equalTo: content.centerYAnchor),
    ])
    window.center()
    // Not "main": that remembers the narrow window of before the timeline.
    window.setFrameAutosaveName("editor")
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  /// Clicking the Dock icon brings a closed window back.
  func applicationShouldHandleReopen(_: NSApplication, hasVisibleWindows: Bool) -> Bool {
    if !hasVisibleWindows { window.makeKeyAndOrderFront(nil) }
    return true
  }

  /// Links meant for a new tab open in the person's browser.
  func webView(
    _: WKWebView, createWebViewWith _: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures _: WKWindowFeatures
  ) -> WKWebView? {
    openOutside(action.request.url)
    return nil
  }

  /// The window itself only ever shows AnyMedia.
  func webView(_: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
    guard action.targetFrame?.isMainFrame == true, let url = action.request.url else { return .allow }
    if url.host == address?.host, url.port == address?.port { return .allow }
    openOutside(url)
    return .cancel
  }

  private func openOutside(_ url: URL?) {
    if let url, ["http", "https"].contains(url.scheme) { NSWorkspace.shared.open(url) }
  }

  @objc private func reload() { page.reload() }

  /// Without an Edit menu, ⌘C and ⌘V would do nothing in the page.
  private func menu() -> NSMenu {
    func submenu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
      let item = NSMenuItem()
      item.submenu = NSMenu(title: title)
      items.forEach { item.submenu!.addItem($0) }
      return item
    }
    func item(_ title: String, _ action: Selector, _ key: String) -> NSMenuItem {
      NSMenuItem(title: title, action: action, keyEquivalent: key)
    }
    let bar = NSMenu()
    bar.addItem(submenu("AnyMedia", [
      item("隱藏 AnyMedia", #selector(NSApplication.hide(_:)), "h"),
      .separator(),
      item("結束 AnyMedia", #selector(NSApplication.terminate(_:)), "q"),
    ]))
    bar.addItem(submenu("編輯", [
      item("還原", Selector(("undo:")), "z"),
      item("重做", Selector(("redo:")), "Z"),
      .separator(),
      item("剪下", #selector(NSText.cut(_:)), "x"),
      item("拷貝", #selector(NSText.copy(_:)), "c"),
      item("貼上", #selector(NSText.paste(_:)), "v"),
      item("全選", #selector(NSText.selectAll(_:)), "a"),
    ]))
    bar.addItem(submenu("視窗", [
      item("重新載入", #selector(reload), "r"),
      item("縮到最小", #selector(NSWindow.performMiniaturize(_:)), "m"),
      item("關閉視窗", #selector(NSWindow.performClose(_:)), "w"),
    ]))
    return bar
  }
}

@main
enum Main {
  @MainActor static func main() {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { app.run() }
  }
}
