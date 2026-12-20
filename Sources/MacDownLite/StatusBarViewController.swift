import AppKit

final class StatusBarViewController: NSViewController {

    var onZoom: ((Double) -> Void)?

    private let saveLabel = NSTextField(labelWithString: "已保存")
    private let countLabel = NSTextField(labelWithString: "0 字")
    private let pageLabel = NSTextField(labelWithString: "共 1 页")
    private let zoomLabel = NSTextField(labelWithString: "100%")
    private var slider: NSSlider!

    override func loadView() {
        let container = NSView()
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor
        for label in [saveLabel, countLabel, pageLabel, zoomLabel] {
            label.font = NSFont.systemFont(ofSize: 11)
            label.textColor = .secondaryLabelColor
        }
        saveLabel.widthAnchor.constraint(equalToConstant: 90).isActive = true
        pageLabel.widthAnchor.constraint(equalToConstant: 90).isActive = true
        zoomLabel.widthAnchor.constraint(equalToConstant: 44).isActive = true

        slider = NSSlider(value: 1, minValue: 0.5, maxValue: 2, target: self, action: #selector(changeZoom))
        slider.widthAnchor.constraint(equalToConstant: 100).isActive = true
        let spacer = NSView()
        spacer.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let stack = NSStackView(views: [saveLabel, countLabel, spacer, pageLabel, slider, zoomLabel])
        stack.orientation = .horizontal
        stack.alignment = .centerY
        stack.spacing = 10
        stack.edgeInsets = NSEdgeInsets(top: 2, left: 12, bottom: 2, right: 12)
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

    func update(saved: Bool, words: Int, characters: Int) {
        saveLabel.stringValue = saved ? "已自动保存" : "正在编辑…"
        countLabel.stringValue = "\(words) 字 · \(characters) 字符"
    }

    func updateZoom(_ value: Double) {
        slider.doubleValue = value
        zoomLabel.stringValue = "\(Int((value * 100).rounded()))%"
    }

    func updatePageCount(_ count: Int) {
        pageLabel.stringValue = "共 \(max(1, count)) 页"
    }

    @objc private func changeZoom() {
        let value = slider.doubleValue
        zoomLabel.stringValue = "\(Int((value * 100).rounded()))%"
        onZoom?(value)
    }
}
