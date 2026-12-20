import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const output = resolve(root, "build/editor-smoke");
await mkdir(output, { recursive: true });

const mime = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".md": "text/plain", ".map": "application/json",
};
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const path = resolve(root, `.${pathname}`);
    if (!path.startsWith(root + sep)) throw new Error("Invalid path");
    const data = await readFile(path);
    response.writeHead(200, { "Content-Type": `${mime[extname(path)] || "application/octet-stream"}; charset=utf-8` });
    response.end(data);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
});
await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
const address = server.address();
const base = `http://127.0.0.1:${address.port}`;

const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {}),
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.stack));

try {
  await page.goto(`${base}/Resources/editor/index.html`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__macdownEvents?.some((event) => event.type === "ready"));

  const report = `---
title: 端到端测试
macdown:
  version: 1
  style: chinese-report
  page:
    size: A4
    margins: { top: 2.54, right: 3.17, bottom: 2.54, left: 3.17 }
    differentFirst: true
  headers:
    default: 内部资料
    first: 首页页眉
  footers:
    default: 第 {{PAGE}} 页，共 {{NUMPAGES}} 页
---

# 2026 年度报告

本报告包含 **加粗**、*斜体*、==高亮==、公式 $E = mc^2$ 和脚注[^1]。

| 项目 | 结果 |
|:---|---:|
| 表格 | 通过 |

- [x] 已完成
- [ ] 待完成

[^1]: 脚注内容。
`;
  const loaded = await page.evaluate(async (markdown) => {
    await window.MacDownEditor.loadMarkdown(markdown, "e2e.md");
    return {
      markdown: window.MacDownEditor.saveMarkdown(),
      outline: window.MacDownEditor.snapshot().outline,
      json: window.MacDownEditor.getJSON(),
    };
  }, report);
  assert.equal(loaded.outline[0].text, "2026 年度报告");
  assert.match(loaded.markdown, /\*\*加粗\*\*/);
  assert.match(loaded.markdown, /\$E = mc\^2\$/);
  assert.match(loaded.markdown, /\| :--- \| ---: \|/);
  assert.match(loaded.markdown, /- \[x\] 已完成/);

  const edited = await page.evaluate(async () => {
    const editor = document.getElementById("document").getEditor();
    editor.chain().focus().insertContentAt(editor.state.doc.content.size, {
      type: "paragraph",
      content: [{ type: "text", text: "自动保存测试正文。" }],
    }).run();
    await new Promise((resolveWait) => setTimeout(resolveWait, 350));
    return window.MacDownEditor.saveMarkdown();
  });
  assert.match(edited, /自动保存测试正文/);

  const formatted = await page.evaluate(async () => {
    await window.MacDownEditor.loadMarkdown("# 标题\n\n正文。\n", "format.md");
    const editor = document.getElementById("document").getEditor();
    editor.chain().focus().setTextSelection({ from: 1, to: 3 }).run();
    window.MacDownEditor.execute("bold");
    return window.MacDownEditor.saveMarkdown();
  });
  assert.match(formatted, /\*\*标题\*\*/);

  const longBody = Array.from({ length: 90 }, (_, index) =>
    `## 第 ${index + 1} 节\n\n这是用于验证逐行分页与页眉页脚的中文正文。`.repeat(8)
  ).join("\n\n");
  const printDocument = await page.evaluate(async (body) => {
    await window.MacDownEditor.loadMarkdown(`---
macdown:
  page:
    size: A4
  headers:
    default: 内部资料
  footers:
    default: 第 {{PAGE}} 页，共 {{NUMPAGES}} 页
---

${body}`, "print.md");
    return window.MacDownEditor.printHTML();
  }, longBody);
  assert.ok(printDocument.pageCount >= 2);
  assert.match(printDocument.html, /内部资料/);
  assert.match(printDocument.html, />1</);
  assert.match(printDocument.html, />2</);
  await writeFile(resolve(output, "e2e-print.html"), printDocument.html);

  const outlineJump = await page.evaluate(async () => {
    const scrollables = [];
    const visit = (rootNode) => {
      if (!rootNode) return;
      for (const element of rootNode.querySelectorAll?.("*") || []) {
        if (element.scrollHeight > element.clientHeight + 100) scrollables.push(element);
        if (element.shadowRoot) visit(element.shadowRoot);
      }
    };
    visit(document);
    const before = Math.max(...scrollables.map((element) => element.scrollTop));
    const outline = window.MacDownEditor.snapshot().outline;
    window.MacDownEditor.goToBlock(outline[outline.length - 1].index);
    await new Promise((resolveWait) => setTimeout(resolveWait, 900));
    const after = Math.max(...scrollables.map((element) => element.scrollTop));
    return { before, after };
  });
  assert.ok(outlineJump.after > outlineJump.before + 200, "Outline selection must scroll the canvas");

  await page.goto(`${base}/Resources/editor/index.html?demo=1`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  const canvas = await page.evaluate(() => {
    const found = [];
    const visit = (rootNode) => {
      if (!rootNode) return;
      for (const element of rootNode.querySelectorAll?.("*") || []) {
        if (element.tagName === "CANVAS") found.push(element);
        if (element.shadowRoot) visit(element.shadowRoot);
      }
    };
    visit(document);
    return found.map((canvas) => {
      const context = canvas.getContext("2d");
      if (!context || !canvas.width || !canvas.height) return 0;
      const pixels = context.getImageData(0, 0, Math.min(canvas.width, 300), Math.min(canvas.height, 300)).data;
      let changed = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index + 3] && (pixels[index] < 245 || pixels[index + 1] < 245 || pixels[index + 2] < 245)) changed += 1;
      }
      return changed;
    });
  });
  assert.ok(canvas.some((count) => count > 10), "Canvas should contain visible document pixels");
  await page.screenshot({ path: resolve(output, "e2e-editor-1440.png") });
  await page.setViewportSize({ width: 900, height: 640 });
  await page.screenshot({ path: resolve(output, "e2e-editor-900.png") });

  const docxBase64 = await page.evaluate(() => window.MacDownEditor.saveDOCX());
  const docx = Buffer.from(docxBase64, "base64");
  assert.ok(docx.length > 5000);
  assert.equal(docx.subarray(0, 2).toString(), "PK");
  await writeFile(resolve(output, "e2e.docx"), docx);

  await page.goto(`${base}/build/editor-smoke/e2e-print.html`, { waitUntil: "networkidle" });
  await page.pdf({
    path: resolve(output, "e2e.pdf"),
    printBackground: true,
    width: `${printDocument.paperWidth / 72}in`,
    height: `${printDocument.paperHeight / 72}in`,
    margin: { top: 0, right: 0, bottom: 0, left: 0 },
  });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({
    pages: printDocument.pageCount,
    docxBytes: docx.length,
    canvas,
    outlineJump,
    screenshots: ["e2e-editor-1440.png", "e2e-editor-900.png"],
    output,
  }, null, 2));
} finally {
  await browser.close();
  await new Promise((resolveClose) => server.close(resolveClose));
}
