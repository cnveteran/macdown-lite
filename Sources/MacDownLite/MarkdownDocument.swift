import AppKit
import UniformTypeIdentifiers

@objc(MarkdownDocument)
final class MarkdownDocument: NSDocument {

    var markdown: String = ""
    private var retainedWindowControllers: [NSWindowController] = []

    override class var autosavesInPlace: Bool { true }

    override class func canConcurrentlyReadDocuments(ofType typeName: String) -> Bool { false }

    override func makeWindowControllers() {
        // Older 2.0 builds accidentally autosaved empty untitled drafts during
        // startup. Never restore those placeholders over a real launched file.
        if fileURL == nil && markdown.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            DispatchQueue.main.async { [weak self] in self?.close() }
            return
        }
        let controller = ViewerWindowController(document: self)
        retainedWindowControllers.append(controller)
        addWindowController(controller)
    }

    override func data(ofType typeName: String) throws -> Data {
        guard let data = markdown.data(using: .utf8) else {
            throw NSError(domain: "MacDownLite", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "无法将文档编码为 UTF-8。",
            ])
        }
        return data
    }

    override func read(from url: URL, ofType typeName: String) throws {
        if let value = try? String(contentsOf: url, encoding: .utf8) {
            markdown = value
            return
        }
        var encoding: String.Encoding = .utf8
        markdown = try String(contentsOf: url, usedEncoding: &encoding)
    }

    func reloadFromDisk() throws {
        guard let fileURL else { return }
        try read(from: fileURL, ofType: fileType ?? "public.plain-text")
    }

    func applyExternalChange(_ text: String) {
        markdown = text
        updateChangeCount(.changeCleared)
        for case let controller as ViewerWindowController in windowControllers {
            controller.render()
        }
    }
}
