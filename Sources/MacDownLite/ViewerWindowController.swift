import AppKit
import WebKit

final class ViewerWindowController: NSWindowController {

    let editorVC = EditorViewController()
    private let outlineVC = OutlineViewController()
    private let formatVC = FormatBarViewController()
    private let statusVC = StatusBarViewController()
    private let splitVC = NSSplitViewController()
    private let model: MarkdownDocument
    private var outlineItem: NSSplitViewItem!
    private var modeControl: NSSegmentedControl!
    private var watcher: FileWatcher?
    private var hasPresentedEditorError = false
    private var autoFitZoom = true
    private var isAutoFitting = false

    private(set) var isEditing = true
    var onClose: ((ViewerWindowController) -> Void)?
    var onOpenURLs: (([URL]) -> Void)?

    private var documentModel: MarkdownDocument { model }
    var fileURL: URL {
        documentModel.fileURL ?? FileManager.default.temporaryDirectory.appendingPathComponent("未命名文档.md")
    }
    var webView: DropWebView { editorVC.webView }
    var currentMarkdown: String { documentModel.markdown }
    private static let autosaveName = "MacDownLite2Window"

    init(document: MarkdownDocument) {
        self.model = document
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 840),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.minSize = NSSize(width: 900, height: 600)
        window.tabbingMode = .preferred
        window.isRestorable = false
        window.titlebarAppearsTransparent = false

        super.init(window: window)
        configureContent()
        configureToolbar()
        window.delegate = self

        if !window.setFrameUsingName(Self.autosaveName) { window.center() }
        window.setFrameAutosaveName(Self.autosaveName)

        editorVC.onReady = { [weak self] in self?.render() }
        editorVC.onLoad = { [weak self] snapshot in
            guard let self else { return }
            self.documentModel.markdown = snapshot.markdown
            self.update(snapshot, dirty: false)
        }
        editorVC.onChange = { [weak self] snapshot in
            guard let self else { return }
            self.documentModel.markdown = snapshot.markdown
            self.documentModel.updateChangeCount(.changeDone)
            self.update(snapshot, dirty: true)
        }
        editorVC.onLayout = { [weak self] count in self?.statusVC.updatePageCount(count) }
        editorVC.onError = { [weak self] message in self?.presentEditorError(message) }
        editorVC.onDropFiles = { [weak self] urls in self?.onOpenURLs?(urls) }
        editorVC.onViewportChange = { [weak self] width in self?.fitZoom(width) }

        outlineVC.onSelect = { [weak self] index in self?.editorVC.goToBlock(index) }
        formatVC.onCommand = { [weak self] command, value in self?.editorVC.execute(command, value: value) }
        formatVC.onInsertImage = { [weak self] in self?.insertImage() }
        statusVC.onZoom = { [weak self] value in self?.zoom = value }

        updateTitle()
        startWatching()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not supported") }

    deinit { watcher?.stop() }

    private func configureContent() {
        outlineVC.title = "大纲"
        outlineItem = NSSplitViewItem(viewController: outlineVC)
        outlineItem.minimumThickness = 140
        outlineItem.maximumThickness = 240
        outlineItem.preferredThicknessFraction = 0.14
        outlineItem.holdingPriority = NSLayoutConstraint.Priority(490)
        outlineItem.canCollapse = true

        let editorItem = NSSplitViewItem(viewController: editorVC)
        editorItem.minimumThickness = 520
        editorItem.holdingPriority = .defaultLow
        splitVC.addSplitViewItem(outlineItem)
        splitVC.addSplitViewItem(editorItem)

        let container = NSView()
        for child in [formatVC.view, splitVC.view, statusVC.view] {
            child.translatesAutoresizingMaskIntoConstraints = false
            container.addSubview(child)
        }
        formatVC.view.heightAnchor.constraint(equalToConstant: 38).isActive = true
        statusVC.view.heightAnchor.constraint(equalToConstant: 27).isActive = true
        NSLayoutConstraint.activate([
            formatVC.view.topAnchor.constraint(equalTo: container.topAnchor),
            formatVC.view.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            formatVC.view.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            splitVC.view.topAnchor.constraint(equalTo: formatVC.view.bottomAnchor),
            splitVC.view.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            splitVC.view.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            splitVC.view.bottomAnchor.constraint(equalTo: statusVC.view.topAnchor),
            statusVC.view.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            statusVC.view.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            statusVC.view.bottomAnchor.constraint(equalTo: container.bottomAnchor),
        ])

        let content = NSViewController()
        content.view = container
        window?.contentViewController = content
    }

    private func configureToolbar() {
        let toolbar = NSToolbar(identifier: "MacDownLite.Document")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        toolbar.allowsUserCustomization = false
        window?.toolbar = toolbar
        window?.toolbarStyle = .unifiedCompact
    }

    func render() {
        editorVC.documentDirectory = documentModel.fileURL?.deletingLastPathComponent()
        editorVC.loadMarkdown(documentModel.markdown, filename: documentModel.displayName)
        editorVC.setEditable(isEditing, viewMode: isEditing ? "print" : "web")
        editorVC.setZoom(Settings.zoom)
        statusVC.updateZoom(Settings.zoom)
        updateTitle()
    }

    func reload() {
        do {
            try documentModel.reloadFromDisk()
            render()
        } catch {
            showError(error)
        }
    }

    func save() {
        documentModel.save(self)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
            guard let self else { return }
            self.statusVC.update(saved: !self.documentModel.isDocumentEdited,
                                 words: self.currentWords,
                                 characters: self.currentCharacters)
            self.updateTitle()
        }
    }

    func saveAs() { documentModel.saveAs(self) }

    private var currentWords = 0
    private var currentCharacters = 0

    private func update(_ snapshot: EditorSnapshot, dirty: Bool) {
        outlineVC.entries = snapshot.outline
        currentWords = snapshot.words
        currentCharacters = snapshot.characters
        statusVC.update(saved: !dirty && !documentModel.isDocumentEdited,
                        words: snapshot.words,
                        characters: snapshot.characters)
        updateTitle()
    }

    private func updateTitle() {
        window?.title = documentModel.displayName
        window?.isDocumentEdited = documentModel.isDocumentEdited
    }

    func toggleEditor() {
        isEditing.toggle()
        modeControl?.selectedSegment = isEditing ? 0 : 1
        formatVC.view.isHidden = !isEditing
        editorVC.setEditable(isEditing, viewMode: isEditing ? "print" : "web")
    }

    var zoom: Double {
        get { Settings.zoom }
        set {
            if !isAutoFitting { autoFitZoom = false }
            let value = min(max(newValue, 0.5), 2.0)
            Settings.zoom = value
            editorVC.setZoom(value)
            statusVC.updateZoom(value)
        }
    }

    func zoomIn() { zoom += 0.1 }
    func zoomOut() { zoom -= 0.1 }
    func zoomReset() {
        autoFitZoom = true
        fitZoom(editorVC.view.bounds.width)
    }
    func restoreZoom() { editorVC.setZoom(Settings.zoom) }

    private func fitZoom(_ width: CGFloat) {
        guard autoFitZoom, width > 0 else { return }
        let fit = min(1.0, max(0.5, Double((width - 36) / 794)))
        guard abs(fit - Settings.zoom) > 0.015 else { return }
        isAutoFitting = true
        zoom = fit
        isAutoFitting = false
    }

    func showFindBar() { editorVC.execute("find-dialog") }
    func hideFindBar() {}
    func stepSearchFromMenu(_ direction: Int) { editorVC.execute("find-dialog") }

    func setDocumentStyle(_ style: String) {
        editorVC.setDocumentStyle(style)
    }

    private func startWatching() {
        guard documentModel.fileURL != nil else { return }
        let watcher = FileWatcher(url: fileURL)
        watcher.onChange = { [weak self] in self?.handleExternalChange() }
        watcher.start()
        self.watcher = watcher
    }

    private func handleExternalChange() {
        guard documentModel.fileURL != nil, let text = try? String(contentsOf: fileURL, encoding: .utf8) else { return }
        guard text != documentModel.markdown else { return }
        guard window?.isVisible == true else { return }
        if !documentModel.isDocumentEdited {
            documentModel.applyExternalChange(text)
            return
        }
        let alert = NSAlert()
        alert.messageText = "磁盘上的文档已更改"
        alert.informativeText = "可以保留当前编辑版本，或放弃当前更改并载入磁盘版本。"
        alert.addButton(withTitle: "保留当前版本")
        alert.addButton(withTitle: "载入磁盘版本")
        guard let window else { return }
        alert.beginSheetModal(for: window) { [weak self] response in
            guard let self, response == .alertSecondButtonReturn else { return }
            self.documentModel.applyExternalChange(text)
        }
    }

    private func insertImage() {
        guard documentModel.fileURL != nil else {
            let alert = NSAlert()
            alert.messageText = "请先保存文档"
            alert.informativeText = "保存后才能把图片复制到文档旁的素材文件夹。"
            if let window { alert.beginSheetModal(for: window) }
            return
        }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.png, .jpeg, .gif, .webP]
        panel.allowsMultipleSelection = false
        guard panel.runModal() == .OK, let source = panel.url else { return }
        do {
            let documentDirectory = fileURL.deletingLastPathComponent()
            let assetsName = fileURL.deletingPathExtension().lastPathComponent + ".assets"
            let assets = documentDirectory.appendingPathComponent(assetsName, isDirectory: true)
            try FileManager.default.createDirectory(at: assets, withIntermediateDirectories: true)
            var destination = assets.appendingPathComponent(source.lastPathComponent)
            if destination.standardizedFileURL != source.standardizedFileURL {
                if FileManager.default.fileExists(atPath: destination.path) {
                    let base = destination.deletingPathExtension().lastPathComponent
                    let ext = destination.pathExtension
                    destination = assets.appendingPathComponent("\(base)-\(UUID().uuidString.prefix(8)).\(ext)")
                }
                try FileManager.default.copyItem(at: source, to: destination)
            }
            let relative = "\(assetsName)/\(destination.lastPathComponent)"
            editorVC.insertImage(relative)
        } catch {
            showError(error)
        }
    }

    private func presentEditorError(_ message: String) {
        NSLog("editor: \(message)")
        guard !hasPresentedEditorError, let window else { return }
        hasPresentedEditorError = true
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "编辑器加载失败"
        alert.informativeText = message
        alert.beginSheetModal(for: window)
    }

    private func showError(_ error: Error) {
        guard let window else { return }
        let alert = NSAlert(error: error)
        alert.beginSheetModal(for: window)
    }
}

extension ViewerWindowController: NSWindowDelegate {

    func windowWillClose(_ notification: Notification) {
        watcher?.stop()
        onClose?(self)
    }
}

extension ViewerWindowController: NSToolbarDelegate {

    private enum Item {
        static let sidebar = NSToolbarItem.Identifier("sidebar")
        static let new = NSToolbarItem.Identifier("new")
        static let open = NSToolbarItem.Identifier("open")
        static let mode = NSToolbarItem.Identifier("mode")
        static let find = NSToolbarItem.Identifier("find")
        static let page = NSToolbarItem.Identifier("page")
        static let export = NSToolbarItem.Identifier("export")
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar)
    }

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [Item.sidebar, Item.new, Item.open, .flexibleSpace, Item.mode, .flexibleSpace,
         Item.find, Item.page, Item.export]
    }

    func toolbar(_ toolbar: NSToolbar,
                 itemForItemIdentifier itemIdentifier: NSToolbarItem.Identifier,
                 willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
        let item = NSToolbarItem(itemIdentifier: itemIdentifier)
        switch itemIdentifier {
        case Item.mode:
            modeControl = NSSegmentedControl(labels: ["编辑", "阅读"], trackingMode: .selectOne,
                                             target: self, action: #selector(changeModeAction))
            modeControl.selectedSegment = isEditing ? 0 : 1
            modeControl.widthAnchor.constraint(equalToConstant: 142).isActive = true
            item.view = modeControl
            item.label = "模式"
        case Item.sidebar:
            configure(item, label: "大纲", symbol: "sidebar.leading", action: #selector(toggleOutline))
        case Item.new:
            configure(item, label: "新建", symbol: "doc.badge.plus", action: #selector(newDocument))
        case Item.open:
            configure(item, label: "打开", symbol: "folder", action: #selector(openDocument))
        case Item.find:
            configure(item, label: "查找", symbol: "magnifyingglass", action: #selector(findDocument))
        case Item.page:
            configure(item, label: "页面设置", symbol: "doc.badge.gearshape", action: #selector(pageSetup))
        case Item.export:
            configure(item, label: "导出", symbol: "square.and.arrow.up", action: #selector(showExportMenu))
        default:
            return nil
        }
        return item
    }

    private func configure(_ item: NSToolbarItem, label: String, symbol: String, action: Selector) {
        let button = NSButton()
        button.bezelStyle = .texturedRounded
        button.image = NSImage(systemSymbolName: symbol, accessibilityDescription: label)
        button.imagePosition = .imageOnly
        button.toolTip = label
        button.target = self
        button.action = action
        item.view = button
        item.label = label
    }

    @objc private func toggleOutline() {
        outlineItem.animator().isCollapsed.toggle()
    }

    @objc private func changeModeAction() { toggleEditor() }
    @objc private func newDocument() { NSApp.sendAction(#selector(AppDelegate.newDocument(_:)), to: nil, from: self) }
    @objc private func openDocument() { NSApp.sendAction(#selector(AppDelegate.openDocument(_:)), to: nil, from: self) }
    @objc private func findDocument() { showFindBar() }
    @objc private func pageSetup() { editorVC.execute("page-size", value: "more") }

    @objc private func showExportMenu() {
        let menu = NSMenu()
        for (title, action) in [("导出 PDF…", #selector(exportPDFAction)), ("导出 Word 文档…", #selector(exportDOCXAction))] {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
            item.target = self
            menu.addItem(item)
        }
        guard let window, let view = window.toolbar?.visibleItems?.first(where: { $0.itemIdentifier == Item.export })?.view else { return }
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: view.bounds.height + 4), in: view)
    }

    @objc private func exportPDFAction() { presentExportPDF() }
    @objc private func exportDOCXAction() { presentExportDocx() }
}
