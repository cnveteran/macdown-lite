import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {

    private var controllers: [ViewerWindowController] = []
    private var pendingURLs: [URL] = []
    private var didFinishLaunching = false
    private let recentMenu = NSMenu()
    private let themeMenu = NSMenu()

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        didFinishLaunching = true
        NSApp.activate(ignoringOtherApps: true)
        let queued = pendingURLs
        pendingURLs.removeAll()
        queued.forEach { open(url: $0) }
        // Finder's document-open event can arrive just after didFinishLaunching.
        // Leave a short window for it instead of placing an untitled window in
        // front of the file the user double-clicked.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
            self?.createInitialDocumentIfNeeded()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationShouldOpenUntitledFile(_ sender: NSApplication) -> Bool { false }

    private func createInitialDocumentIfNeeded() {
        guard controllers.isEmpty, NSDocumentController.shared.documents.isEmpty else { return }
        newDocument(nil)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { newDocument(nil) }
        return true
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard didFinishLaunching else {
            pendingURLs.append(contentsOf: urls)
            return
        }
        urls.forEach { open(url: $0) }
    }

    // Finder can still send the legacy Carbon-era open event depending on
    // LaunchServices routing. Handle it through the same deduplicated path.
    func application(_ sender: NSApplication, openFiles filenames: [String]) {
        filenames.map { URL(fileURLWithPath: $0) }.forEach { open(url: $0) }
        sender.reply(toOpenOrPrint: .success)
    }

    func application(_ sender: NSApplication, openFile filename: String) -> Bool {
        open(url: URL(fileURLWithPath: filename)) != nil
    }

    @discardableResult
    func open(url: URL) -> ViewerWindowController? {
        let standardized = url.standardizedFileURL
        if let existing = controllers.first(where: {
            $0.document?.fileURL?.standardizedFileURL == standardized
        }) {
            existing.showWindow(nil)
            existing.window?.makeKeyAndOrderFront(nil)
            return existing
        }
        if let existingDocument = NSDocumentController.shared.document(for: standardized),
           let existing = existingDocument.windowControllers.first as? ViewerWindowController {
            if !controllers.contains(where: { $0 === existing }) { controllers.append(existing) }
            existing.showWindow(nil)
            existing.window?.makeKeyAndOrderFront(nil)
            Settings.noteRecent(standardized)
            return existing
        }
        do {
            let document = try MarkdownDocument(contentsOf: standardized, ofType: "public.plain-text")
            return present(document)
        } catch {
            let alert = NSAlert(error: error)
            alert.runModal()
            return nil
        }
    }

    @discardableResult
    private func present(_ document: MarkdownDocument) -> ViewerWindowController? {
        NSDocumentController.shared.addDocument(document)
        let controller = ViewerWindowController(document: document)
        document.addWindowController(controller)
        controllers.append(controller)
        controller.onClose = { [weak self] closed in
            self?.controllers.removeAll { $0 === closed }
            DispatchQueue.main.async { closed.document?.close() }
        }
        controller.onOpenURLs = { [weak self] urls in
            urls.forEach { self?.open(url: $0) }
        }
        controller.showWindow(nil)
        controller.window?.makeKeyAndOrderFront(nil)
        if let url = document.fileURL { Settings.noteRecent(url) }
        return controller
    }

    private var activeController: ViewerWindowController? {
        if let controller = NSApp.keyWindow?.windowController as? ViewerWindowController { return controller }
        return controllers.last
    }

    @objc func newDocument(_ sender: Any?) {
        let document = MarkdownDocument()
        document.fileType = "public.plain-text"
        document.markdown = ""
        present(document)
    }

    @objc func openDocument(_ sender: Any?) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = true
        panel.message = "选择要编辑的 Markdown 文件"
        panel.prompt = "打开"
        if panel.runModal() == .OK { panel.urls.forEach { open(url: $0) } }
    }

    @objc func openRecentFile(_ sender: NSMenuItem) {
        guard let path = sender.representedObject as? String else { return }
        open(url: URL(fileURLWithPath: path))
    }

    @objc func clearRecents(_ sender: Any?) { Settings.clearRecents() }
    @objc func reloadDocument(_ sender: Any?) { activeController?.reload() }
    @objc func toggleEditorMode(_ sender: Any?) { activeController?.toggleEditor() }
    @objc func saveDocument(_ sender: Any?) { activeController?.save() }
    @objc func saveDocumentAs(_ sender: Any?) { activeController?.saveAs() }
    @objc func zoomIn(_ sender: Any?) { activeController?.zoomIn() }
    @objc func zoomOut(_ sender: Any?) { activeController?.zoomOut() }
    @objc func zoomActualSize(_ sender: Any?) { activeController?.zoomReset() }
    @objc func printDocument(_ sender: Any?) { activeController?.printDocument() }
    @objc func exportPDF(_ sender: Any?) { activeController?.presentExportPDF() }
    @objc func exportDocx(_ sender: Any?) { activeController?.presentExportDocx() }
    @objc func performFind(_ sender: Any?) { activeController?.showFindBar() }
    @objc func findNext(_ sender: Any?) { activeController?.stepSearchFromMenu(1) }
    @objc func findPrevious(_ sender: Any?) { activeController?.stepSearchFromMenu(-1) }
    @objc func hideFindBar(_ sender: Any?) { activeController?.hideFindBar() }

    @objc func selectTheme(_ sender: NSMenuItem) {
        guard let style = sender.representedObject as? String else { return }
        Settings.themeName = style
        controllers.forEach { $0.setDocumentStyle(style) }
    }

    @objc func showHelp(_ sender: Any?) {
        let document = MarkdownDocument()
        document.fileType = "public.plain-text"
        document.markdown = (try? String(contentsOf: Resources.root.appendingPathComponent("Help.md"), encoding: .utf8)) ?? ""
        present(document)
    }

    private func buildMenu() {
        let mainMenu = NSMenu()
        let appName = "MacDown Lite"

        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appItem.submenu = appMenu
        appMenu.addItem(withTitle: "关于 \(appName)", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        let servicesItem = NSMenuItem(title: "服务", action: nil, keyEquivalent: "")
        let servicesMenu = NSMenu()
        servicesItem.submenu = servicesMenu
        NSApp.servicesMenu = servicesMenu
        appMenu.addItem(servicesItem)
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "隐藏 \(appName)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "隐藏其他", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "全部显示", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "退出 \(appName)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let fileItem = NSMenuItem()
        mainMenu.addItem(fileItem)
        let fileMenu = NSMenu(title: "文件")
        fileItem.submenu = fileMenu
        fileMenu.addItem(withTitle: "新建", action: #selector(newDocument(_:)), keyEquivalent: "n")
        fileMenu.addItem(withTitle: "打开…", action: #selector(openDocument(_:)), keyEquivalent: "o")
        let recentItem = NSMenuItem(title: "打开最近使用", action: nil, keyEquivalent: "")
        recentMenu.delegate = self
        recentItem.submenu = recentMenu
        fileMenu.addItem(recentItem)
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "保存", action: #selector(saveDocument(_:)), keyEquivalent: "s")
        let saveAs = fileMenu.addItem(withTitle: "另存为…", action: #selector(saveDocumentAs(_:)), keyEquivalent: "s")
        saveAs.keyEquivalentModifierMask = [.command, .shift]
        fileMenu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        fileMenu.addItem(.separator())
        let exportItem = NSMenuItem(title: "导出为", action: nil, keyEquivalent: "")
        let exportMenu = NSMenu(title: "导出为")
        for (title, action) in [("PDF…", #selector(exportPDF(_:))), ("Word 文档 (.docx)…", #selector(exportDocx(_:)))] {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
            item.target = self
            exportMenu.addItem(item)
        }
        exportItem.submenu = exportMenu
        fileMenu.addItem(exportItem)
        fileMenu.addItem(withTitle: "打印…", action: #selector(printDocument(_:)), keyEquivalent: "p")

        let editItem = NSMenuItem()
        mainMenu.addItem(editItem)
        let editMenu = NSMenu(title: "编辑")
        editItem.submenu = editMenu
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenu.addItem(.separator())
        let findItems: [(String, Selector, String, NSEvent.ModifierFlags)] = [
            ("查找与替换…", #selector(performFind(_:)), "f", .command),
            ("查找下一个", #selector(findNext(_:)), "g", .command),
            ("查找上一个", #selector(findPrevious(_:)), "g", [.command, .shift]),
        ]
        for (title, action, key, mask) in findItems {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
            item.keyEquivalentModifierMask = mask
            item.target = self
            editMenu.addItem(item)
        }

        let viewItem = NSMenuItem()
        mainMenu.addItem(viewItem)
        let viewMenu = NSMenu(title: "显示")
        viewItem.submenu = viewMenu
        viewMenu.addItem(withTitle: "重新载入", action: #selector(reloadDocument(_:)), keyEquivalent: "r")
        viewMenu.addItem(withTitle: "编辑 / 阅读模式", action: #selector(toggleEditorMode(_:)), keyEquivalent: "e")
        let themeItem = NSMenuItem(title: "文档版式", action: nil, keyEquivalent: "")
        themeMenu.delegate = self
        themeItem.submenu = themeMenu
        viewMenu.addItem(themeItem)
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "放大", action: #selector(zoomIn(_:)), keyEquivalent: "+")
        viewMenu.addItem(withTitle: "缩小", action: #selector(zoomOut(_:)), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "实际大小", action: #selector(zoomActualSize(_:)), keyEquivalent: "0")
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "进入全屏幕", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
            .keyEquivalentModifierMask = [.command, .control]

        let windowItem = NSMenuItem()
        mainMenu.addItem(windowItem)
        let windowMenu = NSMenu(title: "窗口")
        windowItem.submenu = windowMenu
        windowMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowMenu.addItem(.separator())
        windowMenu.addItem(withTitle: "前置全部窗口", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        NSApp.windowsMenu = windowMenu

        let helpItem = NSMenuItem()
        mainMenu.addItem(helpItem)
        let helpMenu = NSMenu(title: "帮助")
        helpItem.submenu = helpMenu
        helpMenu.addItem(withTitle: "MacDown Lite 帮助", action: #selector(showHelp(_:)), keyEquivalent: "?")
        NSApp.helpMenu = helpMenu
        NSApp.mainMenu = mainMenu
    }

    private func rebuildThemeMenu() {
        themeMenu.removeAllItems()
        for (title, style) in [("中文报告", "chinese-report"), ("现代正文", "modern")] {
            let item = NSMenuItem(title: title, action: #selector(selectTheme(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = style
            item.state = Settings.themeName == style ? .on : .off
            themeMenu.addItem(item)
        }
    }

    private func rebuildRecentMenu() {
        recentMenu.removeAllItems()
        let recents = Settings.recentFiles
        if recents.isEmpty {
            let empty = NSMenuItem(title: "无最近文件", action: nil, keyEquivalent: "")
            empty.isEnabled = false
            recentMenu.addItem(empty)
            return
        }
        for path in recents {
            let item = NSMenuItem(title: (path as NSString).lastPathComponent,
                                  action: #selector(openRecentFile(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = path
            item.toolTip = path
            recentMenu.addItem(item)
        }
        recentMenu.addItem(.separator())
        let clear = NSMenuItem(title: "清除菜单", action: #selector(clearRecents(_:)), keyEquivalent: "")
        clear.target = self
        recentMenu.addItem(clear)
    }
}

extension AppDelegate: NSMenuDelegate {
    func menuNeedsUpdate(_ menu: NSMenu) {
        if menu === themeMenu { rebuildThemeMenu() }
        if menu === recentMenu { rebuildRecentMenu() }
    }
}
