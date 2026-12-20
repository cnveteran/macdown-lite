import AppKit
import Foundation

final class ViewerWindowController: NSWindowController {
    init(document: MarkdownDocument) {
        super.init(window: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not supported") }

    func render() {}
}

var checks = 0
var failures = 0

func expect(_ condition: @autoclosure () -> Bool, _ name: String) {
    checks += 1
    if condition() {
        print("  ok   \(name)")
    } else {
        failures += 1
        print("  FAIL \(name)")
    }
}

@main
enum DocumentTest {
    static func main() throws {
        let directory = URL(fileURLWithPath: NSTemporaryDirectory())
            .appendingPathComponent("macdown-document-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("报告.md")
        let source = "# 中文报告\n\n公式 $E = mc^2$，UTF-8 内容。\n"

        let document = MarkdownDocument()
        document.markdown = source
        let data = try document.data(ofType: "public.plain-text")
        expect(!data.isEmpty, "文档数据非空")
        expect(String(data: data, encoding: .utf8) == source, "UTF-8 往返一致")
        try data.write(to: url)

        let loaded = try MarkdownDocument(contentsOf: url, ofType: "public.plain-text")
        expect(loaded.markdown == source, "NSDocument 从磁盘读取")
        expect(loaded.fileURL?.standardizedFileURL == url.standardizedFileURL, "保留文件 URL")
        expect(MarkdownDocument.autosavesInPlace, "启用原地自动保存")

        let associated = MarkdownDocument()
        associated.markdown = "用于验证窗口关联的非空文档。"
        associated.makeWindowControllers()
        expect(associated.windowControllers.count == 1, "窗口控制器与文档正确关联")
        expect(associated.windowControllers.first?.document === associated, "窗口控制器引用同一文档")

        let changed = source + "\n自动保存测试。\n"
        loaded.markdown = changed
        loaded.updateChangeCount(.changeDone)
        try loaded.write(to: url, ofType: "public.plain-text")
        let reread = try MarkdownDocument(contentsOf: url, ofType: "public.plain-text")
        expect(reread.markdown == changed, "修改后重新读取一致")
        expect(reread.markdown.contains("自动保存测试"), "新增中文内容存在")

        print("checks=\(checks) failures=\(failures)")
        if failures > 0 { exit(1) }
    }
}
