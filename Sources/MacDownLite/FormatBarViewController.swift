import AppKit

final class FormatBarViewController: NSViewController {

    var onCommand: ((String, String?) -> Void)?
    var onInsertImage: (() -> Void)?

    private let stylePopup = NSPopUpButton()

    override func loadView() {
        let container = NSView()
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor

        stylePopup.addItems(withTitles: ["正文", "标题 1", "标题 2", "标题 3", "引用"])
        stylePopup.target = self
        stylePopup.action = #selector(changeStyle)
        stylePopup.font = NSFont.systemFont(ofSize: 12)
        stylePopup.widthAnchor.constraint(equalToConstant: 96).isActive = true

        let bold = button("bold", symbol: "bold", command: "bold")
        let italic = button("italic", symbol: "italic", command: "italic")
        let underline = button("underline", symbol: "underline", command: "underline")
        let strike = button("strike", symbol: "strikethrough", command: "strike")
        let bullets = button("bullets", symbol: "list.bullet", command: "bullet-list")
        let numbered = button("numbered", symbol: "list.number", command: "ordered-list")
        let align = menuButton(
            "align",
            symbol: "text.alignleft",
            items: [("左对齐", "align-left"), ("居中", "align-center"), ("右对齐", "align-right"), ("两端对齐", "justify")]
        )
        let insert = NSButton()
        configure(insert, symbol: "plus", fallback: "+")
        insert.toolTip = "插入"
        let insertMenu = NSMenu()
        let insertItems: [(String, String, String?)] = [
            ("表格…", "insert-table", nil),
            ("图片…", "image", nil),
            ("分页符", "page-break", nil),
            ("数学公式", "equation", "plain"),
            ("页眉", "header", nil),
            ("页脚", "footer", nil),
            ("自动页码", "page-number", "bottom"),
        ]
        for (title, command, value) in insertItems {
            let item = NSMenuItem(title: title, action: #selector(runMenuCommand(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = value == nil ? command : "\(command):\(value!)"
            insertMenu.addItem(item)
        }
        insert.menu = insertMenu

        let undo = button("undo", symbol: "arrow.uturn.backward", command: "undo")
        let redo = button("redo", symbol: "arrow.uturn.forward", command: "redo")
        let spacer = NSView()
        spacer.setContentHuggingPriority(.defaultLow, for: .horizontal)

        let stack = NSStackView(views: [
            stylePopup, bold, italic, underline, strike,
            separator(), bullets, numbered, align, separator(), insert, spacer, undo, redo,
        ])
        stack.orientation = .horizontal
        stack.alignment = .centerY
        stack.spacing = 4
        stack.edgeInsets = NSEdgeInsets(top: 5, left: 10, bottom: 5, right: 10)
        stack.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            stack.topAnchor.constraint(equalTo: container.topAnchor),
            stack.bottomAnchor.constraint(equalTo: container.bottomAnchor),
        ])
        self.view = container
    }

    private func button(_ identifier: String, symbol: String, command: String) -> NSButton {
        let button = NSButton()
        configure(button, symbol: symbol, fallback: identifier)
        button.toolTip = identifier
        button.action = #selector(runButtonCommand(_:))
        button.identifier = NSUserInterfaceItemIdentifier(command)
        return button
    }

    private func configure(_ button: NSButton, symbol: String, fallback: String) {
        button.bezelStyle = .texturedRounded
        button.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
        button.imagePosition = .imageOnly
        button.target = self
        button.widthAnchor.constraint(equalToConstant: 30).isActive = true
        button.heightAnchor.constraint(equalToConstant: 26).isActive = true
    }

    private func menuButton(_ identifier: String, symbol: String, items: [(String, String)]) -> NSButton {
        let button = NSButton()
        configure(button, symbol: symbol, fallback: identifier)
        button.toolTip = "对齐方式"
        let menu = NSMenu()
        for (title, command) in items {
            let item = NSMenuItem(title: title, action: #selector(runMenuCommand(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = command
            menu.addItem(item)
        }
        button.menu = menu
        return button
    }

    private func separator() -> NSBox {
        let line = NSBox()
        line.boxType = .separator
        line.widthAnchor.constraint(equalToConstant: 1).isActive = true
        line.heightAnchor.constraint(equalToConstant: 20).isActive = true
        return line
    }

    @objc private func changeStyle() {
        let values = ["Normal", "Heading1", "Heading2", "Heading3", "IntenseQuote"]
        onCommand?("style", values[stylePopup.indexOfSelectedItem])
    }

    @objc private func runButtonCommand(_ sender: NSButton) {
        guard let identifier = sender.identifier else { return }
        onCommand?(identifier.rawValue, nil)
    }

    @objc private func runMenuCommand(_ sender: NSMenuItem) {
        guard let value = sender.representedObject as? String else { return }
        if value == "image" {
            onInsertImage?()
            return
        }
        let parts = value.split(separator: ":", maxSplits: 1).map(String.init)
        onCommand?(parts[0], parts.count > 1 ? parts[1] : nil)
    }
}
