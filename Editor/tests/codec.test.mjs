import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeDocument,
  documentOutline,
  documentStatistics,
  encodeDocument,
} from "../src/codec.js";

test("plain Markdown stays free of front matter", () => {
  const decoded = decodeDocument("# 标题\n\n正文 **加粗**。\n");
  const encoded = encodeDocument(decoded.json, decoded.metadata, decoded.hadFrontMatter);
  assert.equal(encoded, "# 标题\n\n正文 **加粗**。\n");
  assert.deepEqual(documentOutline(decoded.json), [{ index: 0, level: 1, text: "标题" }]);
  assert.deepEqual(documentStatistics(decoded.json), { characters: 7, words: 6 });
});

test("page setup and automatic page fields round-trip", () => {
  const source = `---
title: 年度报告
macdown:
  version: 1
  style: chinese-report
  page:
    size: A4
    orientation: landscape
    margins:
      top: 2.54
      right: 3.17
      bottom: 2.54
      left: 3.17
    differentFirst: true
    oddEven: true
  headers:
    default: 机密文件
    first: 首页页眉
  footers:
    default: 第 {{PAGE}} 页，共 {{NUMPAGES}} 页
---

# 第一章

正文。
`;
  const decoded = decodeDocument(source);
  assert.equal(decoded.json.attrs.sectionProperties.pageSize.orientation, "landscape");
  assert.equal(decoded.json.attrs.sectionProperties.titlePage, true);
  assert.equal(decoded.json.attrs.documentExtras.settings.evenAndOddHeaders, true);
  const footer = JSON.stringify(decoded.json.attrs.sectionFooters.default);
  assert.match(footer, /PAGE/);
  assert.match(footer, /NUMPAGES/);

  const encoded = encodeDocument(decoded.json, decoded.metadata, decoded.hadFrontMatter);
  const reopened = decodeDocument(encoded);
  assert.equal(reopened.metadata.title, "年度报告");
  assert.equal(reopened.metadata.macdown.page.oddEven, true);
  assert.match(reopened.metadata.macdown.footers.default, /\{\{PAGE\}\}/);
  assert.match(reopened.metadata.macdown.footers.default, /\{\{NUMPAGES\}\}/);
  assert.equal(encodeDocument(reopened.json, reopened.metadata, reopened.hadFrontMatter), encoded);
});

test("unknown front matter and raw HTML survive", () => {
  const source = `---
title: 保留字段
custom:
  owner: research
---

<div class="note">保留 HTML</div>
`;
  const decoded = decodeDocument(source);
  const encoded = encodeDocument(decoded.json, decoded.metadata, decoded.hadFrontMatter);
  assert.match(encoded, /owner: research/);
  assert.match(encoded, /保留 HTML/);
});

test("Chinese report style is applied", () => {
  const { json } = decodeDocument("正文\n");
  const normal = json.attrs.styles.paragraphStyles.find((style) => style.id === "Normal");
  assert.equal(normal.run.font.eastAsia, "Songti SC");
  assert.equal(normal.run.size, 12);
  assert.equal(normal.paragraph.alignment, "both");
  assert.equal(normal.paragraph.indent.firstLine, 480);
});

test("page-only configuration initializes document settings", () => {
  const decoded = decodeDocument(`---
macdown:
  page:
    size: A4
---

正文。
`);
  assert.deepEqual(decoded.json.attrs.documentExtras.settings, {});
  assert.equal(decoded.json.attrs.sectionProperties.pageSize.orientation, "portrait");
  const encoded = encodeDocument(decoded.json, decoded.metadata, decoded.hadFrontMatter);
  assert.match(encoded, /size: A4/);
});

test("rich Markdown constructs survive a complete round-trip", () => {
  const source = `*em* **strong** ~~strike~~ \`code\` ==mark== [link](https://example.com) ![alt](image.png)

| A | B |
|:---|---:|
| 1 | 2 |

- [x] done
- [ ] todo

\`\`\`js
const x = 1;
\`\`\`

<div data-page-break="true"></div>
`;
  const decoded = decodeDocument(source);
  const jsonText = JSON.stringify(decoded.json);
  for (const type of ["bold", "italic", "strike", "code", "highlight", "link", "image", "table", "pageBreak"]) {
    assert.match(jsonText, new RegExp(type));
  }
  assert.match(jsonText, /☑ /);
  assert.match(jsonText, /☐ /);
  assert.match(jsonText, /done/);
  assert.match(jsonText, /todo/);
  assert.match(jsonText, /codeLanguage/);
  const encoded = encodeDocument(decoded.json, decoded.metadata, decoded.hadFrontMatter);
  const reopened = decodeDocument(encoded);
  assert.equal(encodeDocument(reopened.json, reopened.metadata, reopened.hadFrontMatter), encoded);
  assert.match(encoded, /\*\*strong\*\*/);
  assert.match(encoded, /`code`/);
  assert.match(encoded, /\| :--- \| ---: \|/);
  assert.match(encoded, /- \[x\] done/);
  assert.match(encoded, /```js/);
  assert.match(encoded, /<div data-page-break="true"><\/div>/);
});

test("TeX and footnote source is protected from Markdown escaping", () => {
  const source = String.raw`行内公式 $E = mc^2$ 与 \(\alpha+\beta\)。

\[
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
\]

脚注[^note]。

[^note]: 脚注正文。

[TOC]
`;
  const decoded = decodeDocument(source);
  const encoded = encodeDocument(decoded.json, decoded.metadata, decoded.hadFrontMatter);
  const reopened = decodeDocument(encoded);
  assert.equal(encodeDocument(reopened.json, reopened.metadata, reopened.hadFrontMatter), encoded);
  assert.match(encoded, /\$E = mc\^2\$/);
  assert.match(encoded, /\\int_\{-\\infty\}/);
  assert.match(encoded, /\[\^note\]/);
  assert.match(encoded, /\[TOC\]/);
});
