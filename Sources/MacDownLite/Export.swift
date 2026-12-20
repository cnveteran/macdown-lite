import AppKit
import WebKit
import UniformTypeIdentifiers

extension ViewerWindowController {

    func presentExportPDF() {
        guard let window else { return }
        let panel = NSOpenSavePanelConfigurator.savePanel(
            type: .pdf,
            name: fileURL.deletingPathExtension().lastPathComponent + ".pdf"
        )
        panel.beginSheetModal(for: window) { [weak self] response in
            guard response == .OK, let url = panel.url else { return }
            self?.exportPDF(to: url)
        }
    }

    func presentExportDocx() {
        guard let window else { return }
        let type = UTType(filenameExtension: "docx") ?? .data
        let panel = NSOpenSavePanelConfigurator.savePanel(
            type: type,
            name: fileURL.deletingPathExtension().lastPathComponent + ".docx"
        )
        panel.beginSheetModal(for: window) { [weak self] response in
            guard response == .OK, let url = panel.url else { return }
            self?.exportDocx(to: url)
        }
    }

    func configuredPrintInfo(size: NSSize? = nil) -> NSPrintInfo {
        let info = NSPrintInfo()
        info.paperSize = size ?? NSSize(width: 595.28, height: 841.89)
        info.topMargin = 0
        info.bottomMargin = 0
        info.leftMargin = 0
        info.rightMargin = 0
        info.horizontalPagination = .fit
        info.verticalPagination = .automatic
        return info
    }

    func exportPDF(to url: URL) {
        Task { @MainActor in
            do {
                let (webView, printDocument) = try await makePrintWebView()
                let info = configuredPrintInfo(size: printDocument.paperSize)
                info.jobDisposition = .save
                info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = url
                let operation = webView.printOperation(with: info)
                operation.showsPrintPanel = false
                operation.showsProgressPanel = false
                operation.runModal(for: window!, delegate: nil, didRun: nil, contextInfo: nil)
                presentExportSuccess(url, format: "PDF")
            } catch {
                presentExportFailure(error)
            }
        }
    }

    func printDocument() {
        Task { @MainActor in
            do {
                let (webView, printDocument) = try await makePrintWebView()
                let operation = webView.printOperation(with: configuredPrintInfo(size: printDocument.paperSize))
                operation.showsPrintPanel = true
                operation.showsProgressPanel = true
                operation.runModal(for: window!, delegate: nil, didRun: nil, contextInfo: nil)
            } catch {
                presentExportFailure(error)
            }
        }
    }

    func exportDocx(to url: URL) {
        Task { @MainActor in
            do {
                let data = try await editorVC.saveDOCX()
                try data.write(to: url, options: .atomic)
                presentExportSuccess(url, format: "Word 文档")
            } catch {
                presentExportFailure(error)
            }
        }
    }

    private func makePrintWebView() async throws -> (WKWebView, EditorPrintDocument) {
        let printDocument = try await editorVC.makePrintDocument()
        let configuration = WKWebViewConfiguration()
        let handler = AssetSchemeHandler()
        handler.documentDirectory = fileURL.deletingLastPathComponent()
        configuration.setURLSchemeHandler(handler, forURLScheme: AssetSchemeHandler.scheme)
        let webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 794, height: 1123), configuration: configuration)
        webView.loadHTMLString(printDocument.html, baseURL: AssetSchemeHandler.baseURL(forDocumentAt: fileURL))
        while webView.isLoading {
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        try await Task.sleep(nanoseconds: 150_000_000)
        return (webView, printDocument)
    }

    private func presentExportSuccess(_ url: URL, format: String) {
        guard let window else { return }
        let alert = NSAlert()
        alert.messageText = "已导出 \(format)"
        alert.informativeText = url.path
        alert.addButton(withTitle: "好")
        alert.addButton(withTitle: "在访达中显示")
        alert.beginSheetModal(for: window) { response in
            if response == .alertSecondButtonReturn {
                NSWorkspace.shared.activateFileViewerSelecting([url])
            }
        }
    }

    private func presentExportFailure(_ error: Error) {
        guard let window else { return }
        let alert = NSAlert(error: error)
        alert.messageText = "导出失败"
        alert.beginSheetModal(for: window)
    }
}

private enum NSOpenSavePanelConfigurator {
    static func savePanel(type: UTType, name: String) -> NSSavePanel {
        let panel = NSSavePanel()
        panel.allowedContentTypes = [type]
        panel.canCreateDirectories = true
        panel.nameFieldStringValue = name
        return panel
    }
}

extension WKWebView {
    @MainActor
    func evaluateJavaScriptAsync(_ script: String) async throws -> Any? {
        try await withCheckedThrowingContinuation { continuation in
            evaluateJavaScript(script) { result, error in
                if let error { continuation.resume(throwing: error) }
                else { continuation.resume(returning: result) }
            }
        }
    }
}
