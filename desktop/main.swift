// ATOMIK — native macOS shell for the ATOMIK DSP web UI.
//
// A Dock app with a standard window: the React UI is bundled in
// Contents/Resources/web and served to a WKWebView through the private
// `atomik://` scheme, so nothing runs in a browser and no local server is needed.

import Cocoa
import UniformTypeIdentifiers
import WebKit

private let appName = "ATOMIK"
private let stageSize = NSSize(width: 1440, height: 1024)   // Figma frame DSP-2X4
private let backgroundColor = NSColor(srgbRed: 0x22 / 255.0, green: 0x22 / 255.0, blue: 0x25 / 255.0, alpha: 1)

// MARK: - Bundle file server

/// Serves the files in Resources/web for atomik://app/<path>.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: URL

    init(root: URL) {
        self.root = root.standardizedFileURL
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return fail(task, code: 400) }
        var path = url.path.removingPercentEncoding ?? url.path
        if path.isEmpty || path == "/" { path = "/index.html" }

        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        // Never serve anything outside the web root.
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            return fail(task, code: 404)
        }

        let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let headers = [
            "Content-Type": type,
            "Content-Length": String(data.count),
            "Cache-Control": "no-cache",
        ]
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func fail(_ task: WKURLSchemeTask, code: Int) {
        let response = HTTPURLResponse(url: task.request.url ?? URL(string: "atomik://app/")!,
                                       statusCode: code, httpVersion: "HTTP/1.1", headerFields: nil)!
        task.didReceive(response)
        task.didFinish()
    }
}

// MARK: - Web view

/// A web view that feels native: no rubber-band "Reload" context menu, no zoom.
final class AppWebView: WKWebView {
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        // Keep only text-editing items (Cut/Copy/Paste) in input fields.
        let keep: Set<String> = ["WKMenuItemIdentifierCut", "WKMenuItemIdentifierCopy", "WKMenuItemIdentifierPaste"]
        menu.items.removeAll { !keep.contains($0.identifier?.rawValue ?? "") }
    }
}

final class WindowController: NSWindowController, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var webView: AppWebView!

    convenience init() {
        let window = NSWindow(contentRect: .zero,
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        self.init(window: window)

        window.title = appName
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = backgroundColor
        window.isMovableByWindowBackground = false
        window.collectionBehavior = [.fullScreenPrimary]
        window.contentMinSize = NSSize(width: 900, height: 640)
        window.contentAspectRatio = stageSize  // always the Figma proportions: no empty bands
        window.setFrameAutosaveName(frameName)
        window.delegate = self

        let config = WKWebViewConfiguration()
        let webRoot = Bundle.main.resourceURL!.appendingPathComponent("web")
        config.setURLSchemeHandler(BundleSchemeHandler(root: webRoot), forURLScheme: "atomik")
        config.websiteDataStore = .default()  // keeps hub address and pairing token between launches
        config.userContentController.add(self, name: "atomikLog")
        config.userContentController.addUserScript(WKUserScript(source: """
            (function () {
              const post = (level, args) => { try { window.webkit.messageHandlers.atomikLog.postMessage(level + ": " + args.map(String).join(" ")); } catch (e) {} };
              window.addEventListener("error", (e) => post("error", [e.message]));
              window.addEventListener("unhandledrejection", (e) => post("rejection", [e.reason]));
              document.documentElement.style.background = "#222225";
            })();
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))

        webView = AppWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsMagnification = false
        webView.allowsBackForwardNavigationGestures = false
        webView.setValue(false, forKey: "drawsBackground")
        if #available(macOS 12.0, *) { webView.underPageBackgroundColor = backgroundColor }
        if #available(macOS 13.3, *) {
            webView.isInspectable = ProcessInfo.processInfo.environment["ATOMIK_INSPECT"] != nil
        }
        window.contentView = webView

        placeWindow(window)
        webView.load(URLRequest(url: URL(string: "atomik://app/index.html")!))
    }

    /// First launch: the Figma frame at 100% (1440×1024 points), shrunk to fit a smaller
    /// screen. The window keeps the frame's proportions and the UI scales with it.
    /// Later launches restore the last frame.
    private let frameName = "ATOMIKMainWindow.v3"

    func actualSize() { placeWindow(window!, restore: false) }

    private func placeWindow(_ window: NSWindow, restore: Bool = true) {
        if restore, window.setFrameUsingName(frameName) { return }
        guard let visible = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame else {
            window.setContentSize(stageSize)
            window.center()
            return
        }
        let margin: CGFloat = 8
        let titleBar = window.frameRect(forContentRect: NSRect(x: 0, y: 0, width: 100, height: 100)).height - 100
        let maxW = visible.width - margin * 2
        let maxH = visible.height - margin * 2 - titleBar
        let scale = min(1, maxW / stageSize.width, maxH / stageSize.height)
        let content = NSSize(width: (stageSize.width * scale).rounded(), height: (stageSize.height * scale).rounded())
        let frame = window.frameRect(forContentRect: NSRect(origin: .zero, size: content))
        let origin = NSPoint(x: visible.midX - frame.width / 2, y: visible.midY - frame.height / 2)
        window.setFrame(NSRect(origin: origin, size: frame.size), display: true)
    }

    // Links that leave the app (none today) open in the default browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, url.scheme != "atomik", action.navigationType == .linkActivated {
            NSWorkspace.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    /// Test hooks (environment only, unused in normal launches):
    ///   ATOMIK_EVAL=<js>       run a script after the page loads
    ///   ATOMIK_SNAPSHOT=<png>  write the rendered window to a PNG after ATOMIK_SNAPSHOT_DELAY s (default 2) and quit
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let env = ProcessInfo.processInfo.environment
        if let js = env["ATOMIK_EVAL"] { webView.evaluateJavaScript(js) }
        guard let out = env["ATOMIK_SNAPSHOT"] else { return }
        let delay = Double(env["ATOMIK_SNAPSHOT_DELAY"] ?? "") ?? 2
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            webView.takeSnapshot(with: nil) { image, error in
                if let tiff = image?.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                   let png = rep.representation(using: .png, properties: [:]) {
                    try? png.write(to: URL(fileURLWithPath: out))
                    print("snapshot \(Int(webView.bounds.width))x\(Int(webView.bounds.height)) -> \(out)")
                } else {
                    print("snapshot failed: \(String(describing: error))")
                }
                NSApp.terminate(nil)
            }
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        NSLog("[web] %@", String(describing: message.body))
    }

    // Native alert/confirm for any window.alert / window.confirm the UI uses.
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: window!) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window!) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func reload() { webView.reload() }

    func runScript(_ js: String) { webView.evaluateJavaScript(js) }
}

// MARK: - App

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var controller: WindowController!

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = buildMenu()
        controller = WindowController()
        controller.showWindow(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    @objc func showSettings(_ sender: Any?) {
        controller.runScript("window.dispatchEvent(new KeyboardEvent('keydown', {key: ',', metaKey: true}))")
    }

    @objc func savePreset(_ sender: Any?) {
        controller.runScript("window.dispatchEvent(new KeyboardEvent('keydown', {key: 's', metaKey: true}))")
    }

    @objc func reloadUI(_ sender: Any?) { controller.reload() }

    @objc func actualSize(_ sender: Any?) {
        controller.actualSize()
    }

    private func buildMenu() -> NSMenu {
        let main = NSMenu()

        let app = NSMenu()
        app.addItem(withTitle: "About \(appName)", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Settings…", action: #selector(showSettings(_:)), keyEquivalent: ",")
        app.addItem(.separator())
        app.addItem(withTitle: "Hide \(appName)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = app.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        app.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Quit \(appName)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        main.addItem(withTitle: appName, action: nil, keyEquivalent: "").submenu = app

        let file = NSMenu(title: "File")
        file.addItem(withTitle: "Save to Preset", action: #selector(savePreset(_:)), keyEquivalent: "s")
        file.addItem(.separator())
        file.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        main.addItem(withTitle: "File", action: nil, keyEquivalent: "").submenu = file

        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        main.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit

        let view = NSMenu(title: "View")
        let reload = view.addItem(withTitle: "Reload Interface", action: #selector(reloadUI(_:)), keyEquivalent: "r")
        reload.keyEquivalentModifierMask = [.command, .option]
        view.addItem(.separator())
        view.addItem(withTitle: "Actual Size", action: #selector(actualSize(_:)), keyEquivalent: "0")
        view.addItem(.separator())
        let fs = view.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fs.keyEquivalentModifierMask = [.command, .control]
        main.addItem(withTitle: "View", action: nil, keyEquivalent: "").submenu = view

        let window = NSMenu(title: "Window")
        window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        window.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        main.addItem(withTitle: "Window", action: nil, keyEquivalent: "").submenu = window
        NSApp.windowsMenu = window

        return main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
