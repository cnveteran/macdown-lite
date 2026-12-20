import AppKit
import WebKit

struct EditorSnapshot {
    let revision: Int
    let markdown: String
    let outline: [OutlineEntry]
    let words: Int
    let characters: Int
}

struct EditorPrintDocument {
    let html: String
    let paperSize: NSSize
    let pageCount: Int
}

final class EditorViewController: NSViewController, WKScriptMessageHandler, WKNavigationDelegate {

    private(set) var webView: DropWebView!
    var onReady: (() -> Void)? {
        didSet {
            guard editorIsReady, onReady != nil else { return }
            DispatchQueue.main.async { [weak self] in self?.onReady?() }
        }
    }
    var onLoad: ((EditorSnapshot) -> Void)?
    var onChange: ((EditorSnapshot) -> Void)?
    var onLayout: ((Int) -> Void)?
    var onError: ((String) -> Void)?
    var onDropFiles: (([URL]) -> Void)?
    var onViewportChange: ((CGFloat) -> Void)?

    private let schemeHandler = AssetSchemeHandler()
    private var pendingLoad: (markdown: String, filename: String)?
    private var editorIsReady = false
    var documentDirectory: URL? {
        get { schemeHandler.documentDirectory }
        set { schemeHandler.documentDirectory = newValue }
    }

    override func loadView() {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(schemeHandler, forURLScheme: AssetSchemeHandler.scheme)
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.userContentController.add(self, name: "macdown")
        configuration.userContentController.add(self, name: "editorError")

        webView = DropWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        webView.onDropFiles = { [weak self] urls in self?.onDropFiles?(urls) }
        self.view = webView

        let url = URL(string: "\(AssetSchemeHandler.scheme)://\(AssetSchemeHandler.bundleHost)/editor/index.html")!
        webView.load(URLRequest(url: url))
    }

    deinit {
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "macdown")
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "editorError")
    }

    override func viewDidLayout() {
        super.viewDidLayout()
        if webView.bounds.width > 0 { onViewportChange?(webView.bounds.width) }
    }

    func loadMarkdown(_ markdown: String, filename: String) {
        guard editorIsReady else {
            pendingLoad = (markdown, filename)
            return
        }
        let script = """
        (async () => {
          if (!window.MacDownEditor) throw new Error('Editor API is unavailable');
          await window.MacDownEditor.loadMarkdown(\(Self.argument(markdown)), \(Self.argument(filename)));
          return true;
        })();
        """
        evaluate(script)
    }

    func execute(_ command: String, value: String? = nil) {
        let valueArgument = value.map(Self.argument) ?? "undefined"
        evaluate("window.MacDownEditor?.execute(\(Self.argument(command)), \(valueArgument));")
    }

    func setEditable(_ editable: Bool, viewMode: String) {
        evaluate("""
        if (window.MacDownEditor) {
          window.MacDownEditor.setEditable(\(editable));
          window.MacDownEditor.setView(\(Self.argument(viewMode)));
        }
        """)
    }

    func setZoom(_ value: Double) {
        evaluate("window.MacDownEditor?.setZoom(\(Int((value * 100).rounded())));")
    }

    func goToBlock(_ index: Int) {
        evaluate("window.MacDownEditor?.goToBlock(\(index));")
    }

    func insertImage(_ relativePath: String) {
        evaluate("window.MacDownEditor?.insertImage(\(Self.argument(relativePath)), \(Self.argument(relativePath)));")
    }

    func setDocumentStyle(_ style: String) {
        evaluate("window.MacDownEditor?.setDocumentStyle(\(Self.argument(style)));")
    }

    func saveDOCX() async throws -> Data {
        let result = try await evaluateAsync("window.MacDownEditor?.saveDOCX();")
        guard let base64 = result as? String, let data = Data(base64Encoded: base64) else {
            throw NSError(domain: "MacDownLite", code: 20, userInfo: [
                NSLocalizedDescriptionKey: "编辑器没有返回有效的 Word 文档。",
            ])
        }
        return data
    }

    func makePrintDocument() async throws -> EditorPrintDocument {
        let result = try await evaluateAsync("window.MacDownEditor?.printHTML();")
        guard let dictionary = result as? [String: Any],
              let html = dictionary["html"] as? String,
              let width = dictionary["paperWidth"] as? Double,
              let height = dictionary["paperHeight"] as? Double else {
            throw NSError(domain: "MacDownLite", code: 21, userInfo: [
                NSLocalizedDescriptionKey: "无法创建分页打印模型。",
            ])
        }
        return EditorPrintDocument(
            html: html,
            paperSize: NSSize(width: width, height: height),
            pageCount: dictionary["pageCount"] as? Int ?? 1
        )
    }

    func evaluate(_ script: String) {
        guard isViewLoaded else { return }
        webView.evaluateJavaScript(script + "\n;null;") { _, error in
            if let error { NSLog("editor javascript: \(error.localizedDescription)") }
        }
    }

    @MainActor
    func evaluateAsync(_ script: String) async throws -> Any? {
        try await withCheckedThrowingContinuation { continuation in
            webView.evaluateJavaScript(script) { result, error in
                if let error { continuation.resume(throwing: error) }
                else { continuation.resume(returning: result) }
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        if message.name == "editorError" {
            let body = message.body as? [String: Any]
            onError?(body?["message"] as? String ?? String(describing: message.body))
            return
        }
        guard let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }
        switch type {
        case "ready":
            editorIsReady = true
            onReady?()
            if let pendingLoad {
                self.pendingLoad = nil
                loadMarkdown(pendingLoad.markdown, filename: pendingLoad.filename)
            }
        case "load", "change":
            guard let snapshot = Self.snapshot(from: body) else { return }
            if type == "load" { onLoad?(snapshot) }
            else { onChange?(snapshot) }
        case "layout":
            onLayout?(body["pageCount"] as? Int ?? 1)
        default:
            break
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        onError?(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        onError?(error.localizedDescription)
    }

    private static func snapshot(from body: [String: Any]) -> EditorSnapshot? {
        guard let markdown = body["markdown"] as? String else { return nil }
        let statistics = body["statistics"] as? [String: Any]
        let rawOutline = body["outline"] as? [[String: Any]] ?? []
        let outline = rawOutline.compactMap { item -> OutlineEntry? in
            guard let index = item["index"] as? Int,
                  let level = item["level"] as? Int,
                  let text = item["text"] as? String else { return nil }
            return OutlineEntry(index: index, level: level, text: text)
        }
        return EditorSnapshot(
            revision: body["revision"] as? Int ?? 0,
            markdown: markdown,
            outline: outline,
            words: statistics?["words"] as? Int ?? 0,
            characters: statistics?["characters"] as? Int ?? 0
        )
    }

    private static func argument(_ value: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [value]),
              let array = String(data: data, encoding: .utf8), array.count >= 2 else {
            return "\"\""
        }
        return String(array.dropFirst().dropLast())
    }
}
