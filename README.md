# MacDown Lite 2.0

**Apple 芯片原生、离线、自动保存的分页 Markdown 中文报告编辑器。**

2.0 在保留普通 `.md` 文件的前提下，从阅读器升级为单文档写作工具：
默认进入所见即所得编辑，正文按行跨页，页眉页脚可直接编辑，PDF 保留文字层，
Word 导出包含原生公式。

## 功能

**写作与分页**
- A4/Letter/Legal/A5、横纵向、页边距、手动分页符
- 段落逐行跨页、孤行控制、表格按行跨页、首页/奇偶页页眉页脚
- `PAGE` / `NUMPAGES` 自动页码
- 标题、正文样式、列表、对齐、表格、图片、链接、代码、任务列表
- 文档大纲、查找替换、适合宽度缩放、编辑/阅读模式

**文档安全**
- 基于 `NSDocument` 的原地自动保存与 macOS 版本历史
- 新建、打开、另存为、最近文件、外部修改冲突提示
- 插入图片复制到 `<文档名>.assets/`，Markdown 使用相对路径

**导出**
- PDF：与编辑分页共用布局结果，逐页文字 DOM 输出，可搜索、可选择
- DOCX：纸张、页边距、页眉页脚、自动页码、表格、图片和公式
- TeX 公式通过 QuireKit 转成 Word 原生 OMML，不是截图

## 系统要求

- macOS 13 或更高
- Apple 芯片（arm64）
- 运行与正常构建完全离线；修改 Web 编辑器源码时需要 Node.js 22+

## 构建与测试

```bash
./build.sh
./tests/run_regression.sh
```

`Resources/editor/` 已包含预编译编辑器，因此以上命令只需 Xcode Command Line Tools。

修改 `Editor/` 后：

```bash
cd Editor
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

也可以使用现有 Chromium：

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chrome-headless-shell npm run test:e2e
```

回归包括旧渲染/查找/打印/导出、Markdown 编解码、NSDocument 读写，以及真实
Canvas 编辑、32 页长文档、页眉页脚、非空像素和 DOCX/PDF 生成。

## Markdown 页面设置

正文仍是普通 Markdown。页面功能写入保留其他字段的 YAML front matter：

```yaml
---
macdown:
  version: 1
  style: chinese-report
  page:
    size: A4
    orientation: portrait
    margins: { top: 2.54, right: 3.17, bottom: 2.54, left: 3.17 }
    differentFirst: true
    oddEven: true
  headers:
    default: 内部资料
  footers:
    default: 第 {{PAGE}} 页，共 {{NUMPAGES}} 页
---
```

没有页面功能的普通文档不会仅因打开就添加 front matter。源码标记、列表缩进和
表格写法在保存时可能规范化。

## 当前边界

- 单文档、单节；不做文件夹工作区、协作、AI 或多节链接页眉。
- Canvas 内公式目前显示可直接修改的受保护 TeX；PDF 和 DOCX 负责图形化/原生公式输出。
- 暂不能映射的 HTML 采用受保护原文，避免静默丢失。
- PDF 是固定版式输出；DOCX 在 Word/WPS 中可能因字体与自身分页规则轻微重排。

## 架构

```text
Markdown + front matter
          │
          ▼
MacDown DocumentCodec ──▶ TipTap JSON ──▶ DOCX + native OMML
          │                    │
          │                    ▼
          │            docen line/page layout
          │                    │
          │                    ├─▶ LeaferJS Canvas editor
          │                    └─▶ paginated text DOM ──▶ searchable PDF
          ▼
NSDocument autosave + Versions
```

## 许可

自有代码使用 MIT。docen、TipTap、LeaferJS、office-open、QuireKit、YAML 及保留的
MacDown/hoedown/Prism/MathJax 组件见 `THIRD-PARTY.md` 与 `licenses/`。
