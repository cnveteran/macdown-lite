import AppKit
import WebKit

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

func findSubview<T: NSView>(_ type: T.Type, in view: NSView) -> T? {
    if let match = view as? T { return match }
    for child in view.subviews {
        if let match = findSubview(type, in: child) { return match }
    }
    return nil
}

@main
enum LayoutTest {
    static func main() {
        _ = NSApplication.shared

        for size in [NSSize(width: 900, height: 640), NSSize(width: 1280, height: 840)] {
            let document = MarkdownDocument()
            document.fileType = "public.plain-text"
            let controller = ViewerWindowController(document: document)
            document.addWindowController(controller)
            controller.window?.setContentSize(size)
            controller.showWindow(nil)
            controller.window?.contentView?.layoutSubtreeIfNeeded()
            RunLoop.current.run(until: Date().addingTimeInterval(0.15))
            controller.window?.contentView?.layoutSubtreeIfNeeded()

            guard let window = controller.window, let content = window.contentView else {
                failures += 1
                print("  FAIL window unavailable at \(Int(size.width))")
                continue
            }
            let webRect = controller.webView.convert(controller.webView.bounds, to: content)
            let table = findSubview(NSTableView.self, in: content)
            let outlineRect = table?.enclosingScrollView?.convert(
                table!.enclosingScrollView!.bounds,
                to: content
            ) ?? .zero
            let split = findSubview(NSSplitView.self, in: content)
            let splitRect = split?.convert(split!.bounds, to: content) ?? .zero

            print(String(
                format: "  %4.0fx%-4.0f split=%.0f(+%.0f) outline=%.0f(+%.0f) web=%.0f(+%.0f) gap=%.0f",
                content.bounds.width, content.bounds.height,
                splitRect.width, splitRect.minX,
                outlineRect.width, outlineRect.minX,
                webRect.width, webRect.minX,
                webRect.minX - outlineRect.maxX
            ))
            expect(content.bounds.width - webRect.maxX <= 2, "画布铺满窗口右侧（\(Int(size.width))）")
            expect(webRect.width >= content.bounds.width - 260, "中央编辑区使用全部剩余宽度（\(Int(size.width))）")
            expect(outlineRect.width >= 135 && outlineRect.width <= 190, "大纲保持紧凑宽度（\(Int(size.width))）")
            expect(outlineRect.width <= content.bounds.width * 0.16, "大纲占比不超过 16%（\(Int(size.width))）")

            controller.window?.close()
        }

        print("checks=\(checks) failures=\(failures)")
        if failures > 0 { exit(1) }
    }
}
