import { Extension } from "@tiptap/core";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import {
  Bold,
  Code,
  docxExtensions,
  Highlight,
  Image,
  Italic,
  PageBreak,
  Paragraph,
  Strike,
  Subscript,
  Superscript,
  Table,
  Underline,
} from "@docen/docx";
import { HEADING_COMPILE_MAP } from "@docen/docx/extensions/paragraph";
import {
  assignOrderedReferences,
  HTML_ORDERED_TEMP,
} from "@docen/docx/extensions/list-numbering";
import {
  FootnoteReferenceToken,
  isProtectedRawText,
  MathBlockToken,
  MathInlineToken,
  ProtectedBlockToken,
} from "./math.js";

const HEADING_PARSE_MAP = Object.fromEntries(
  Object.entries(HEADING_COMPILE_MAP).map(([level, name]) => [name, Number(level)]),
);

function inlineMark(mark, tokenName, delimiter) {
  return {
    markdownTokenName: tokenName,
    parseMarkdown: (token, helpers) => helpers.applyMark(
      mark,
      helpers.parseInline(token.tokens || []),
    ),
    renderMarkdown: (node, helpers) => `${delimiter}${helpers.renderChildren(node)}${delimiter}`,
  };
}

const MarkdownBold = Bold.extend(inlineMark("bold", "strong", "**"));
const MarkdownItalic = Italic.extend(inlineMark("italic", "em", "*"));
const MarkdownStrike = Strike.extend(inlineMark("strike", "del", "~~"));
const MarkdownCode = Code.extend({
  code: true,
  addAttributes() {
    return { ...this.parent?.(), raw: { default: null, rendered: false } };
  },
  markdownTokenName: "codespan",
  parseMarkdown: (token, helpers) => helpers.applyMark("code", [
    helpers.createTextNode(token.text || ""),
  ]),
  renderMarkdown: (node, helpers) => {
    const raw = plainText(node);
    if (node.attrs?.raw || isProtectedRawText(raw)) return raw;
    const content = helpers.renderChildren(node);
    return `\`${content}\``;
  },
});

const MarkdownUnderline = Underline.extend({
  renderMarkdown: (node, helpers) => `<u>${helpers.renderChildren(node)}</u>`,
});
const MarkdownSubscript = Subscript.extend({
  renderMarkdown: (node, helpers) => `<sub>${helpers.renderChildren(node)}</sub>`,
});
const MarkdownSuperscript = Superscript.extend({
  renderMarkdown: (node, helpers) => `<sup>${helpers.renderChildren(node)}</sup>`,
});

const MarkdownHighlight = Highlight.extend({
  ...inlineMark("highlight", "highlight", "=="),
  markdownTokenizer: {
    name: "highlight",
    level: "inline",
    start: "==",
    tokenize(src, _tokens, helpers) {
      const match = src.match(/^==(?=\S)([\s\S]*?\S)==/);
      if (!match) return undefined;
      return {
        type: "highlight",
        raw: match[0],
        text: match[1],
        tokens: helpers.inlineTokens(match[1]),
      };
    },
  },
});

const HeadingTokenBridge = Extension.create({
  name: "headingTokenBridge",
  markdownTokenName: "heading",
  parseMarkdown: (token, helpers) => helpers.createNode(
    "paragraph",
    { heading: HEADING_COMPILE_MAP[token.depth || 1] || "Heading1" },
    helpers.parseInline(token.tokens || []),
  ),
});

function listParagraphs(token, helpers) {
  const output = [];
  const walk = (list, level) => {
    for (const item of list.items || []) {
      const attrs = list.ordered
        ? { numbering: { reference: HTML_ORDERED_TEMP, level } }
        : { bullet: { level } };
      for (const block of item.tokens || []) {
        if (block.type === "text" || block.type === "paragraph") {
          const content = helpers.parseInline((block.tokens || []).filter((child) => child.type !== "checkbox"));
          if (item.task) content.unshift(helpers.createTextNode(item.checked ? "☑ " : "☐ "));
          output.push(helpers.createNode("paragraph", attrs, content));
        } else if (block.type === "list") {
          walk(block, level + 1);
        }
      }
    }
  };
  walk(token, 0);
  return output;
}

const ListTokenBridge = Extension.create({
  name: "listTokenBridge",
  markdownTokenName: "list",
  parseMarkdown: listParagraphs,
});

const TaskListTokenBridge = Extension.create({
  name: "taskListTokenBridge",
  markdownTokenName: "taskList",
  parseMarkdown: (token, helpers) => (token.items || []).map((item) => helpers.createNode(
    "paragraph",
    { bullet: { level: item.indentLevel || 0 } },
    [
      helpers.createTextNode(item.checked ? "☑ " : "☐ "),
      ...helpers.parseInline(item.tokens || []),
    ],
  )),
});

const CodeTokenBridge = Extension.create({
  name: "codeTokenBridge",
  markdownTokenName: "code",
  parseMarkdown: (token, helpers) => helpers.createNode(
    "paragraph",
    {
      style: "Code",
      run: token.lang ? { codeLanguage: token.lang } : null,
    },
    [helpers.createTextNode(token.text || "")],
  ),
});

const HrTokenBridge = Extension.create({
  name: "hrTokenBridge",
  markdownTokenName: "hr",
  parseMarkdown: () => ({ type: "paragraph", attrs: { thematicBreak: true } }),
});

const BlockquoteTokenBridge = Extension.create({
  name: "blockquoteTokenBridge",
  markdownTokenName: "blockquote",
  parseMarkdown: (token, helpers) => helpers.parseChildren(token.tokens || []).map((node) => ({
    ...node,
    attrs: { ...node.attrs, style: "IntenseQuote" },
  })),
});

function cellParagraph(token, helpers) {
  return {
    type: "paragraph",
    ...(token.align ? { attrs: { alignment: token.align } } : {}),
    content: helpers.parseInline(token.tokens || []),
  };
}

function tableRow(cells, helpers, header = false) {
  return {
    type: "tableRow",
    ...(header ? { attrs: { tableHeader: true } } : {}),
    content: cells.map((cell) => ({
      type: "tableCell",
      content: [cellParagraph(cell, helpers)],
    })),
  };
}

function plainText(node) {
  if (node.type === "text") return node.text || "";
  return (node.content || []).map(plainText).join("");
}

function escapeCell(value) {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
}

const MarkdownTable = Table.extend({
  markdownTokenName: "table",
  parseMarkdown: (token, helpers) => ({
    type: "table",
    content: [
      tableRow(token.header || [], helpers, true),
      ...(token.rows || []).map((row) => tableRow(row, helpers)),
    ],
  }),
  renderMarkdown: (node, helpers) => {
    const rows = node.content || [];
    if (!rows.length) return "";
    const renderCell = (cell) => escapeCell(
      (cell.content || []).map((block) => helpers.renderChild(block)).join("<br>"),
    );
    const values = rows.map((row) => (row.content || []).map(renderCell));
    const columns = Math.max(1, ...values.map((row) => row.length));
    const normalized = values.map((row) => Array.from({ length: columns }, (_, index) => row[index] || ""));
    const alignment = (rows[0].content || []).map((cell) => {
      const align = cell.content?.[0]?.attrs?.alignment;
      if (align === "center") return ":---:";
      if (align === "right") return "---:";
      if (align === "left") return ":---";
      return "---";
    });
    while (alignment.length < columns) alignment.push("---");
    return [
      `| ${normalized[0].join(" | ")} |`,
      `| ${alignment.join(" | ")} |`,
      ...normalized.slice(1).map((row) => `| ${row.join(" | ")} |`),
    ].join("\n");
  },
});

const MarkdownImage = Image.extend({
  markdownTokenName: "image",
  parseMarkdown: (token) => ({
    type: "image",
    attrs: {
      src: token.href,
      alt: token.text || "",
      title: token.title || null,
    },
  }),
  renderMarkdown: (node) => {
    const attrs = node.attrs || {};
    const alt = String(attrs.alt || "").replace(/([\[\]])/g, "\\$1");
    const title = attrs.title ? ` "${String(attrs.title).replace(/"/g, '\\"')}"` : "";
    if (attrs.width || attrs.height) {
      const width = attrs.width ? ` width="${Number(attrs.width)}"` : "";
      const height = attrs.height ? ` height="${Number(attrs.height)}"` : "";
      return `<img src="${attrs.src}" alt="${alt}"${width}${height}>`;
    }
    return `![${alt}](${attrs.src}${title})`;
  },
});

const MarkdownParagraph = Paragraph.extend({
  renderMarkdown: (node, helpers, context) => {
    const attrs = node.attrs || {};
    if (attrs.thematicBreak) return "---";
    const content = helpers.renderChildren(node.content || []);
    const level = attrs.heading ? HEADING_PARSE_MAP[attrs.heading] : undefined;
    if (level) return `${"#".repeat(level)} ${content}`;
    if (attrs.style === "Code") {
      const language = attrs.run?.codeLanguage || "";
      return `\`\`\`${language}\n${plainText(node)}\n\`\`\``;
    }
    if (!node.content || node.content.length === 0) {
      const previous = context?.previousNode;
      return previous?.type === "paragraph" && !previous.content?.length ? "&nbsp;" : "";
    }
    return attrs.style === "IntenseQuote" ? `> ${content}` : content;
  },
});

const MarkdownPageBreak = PageBreak.extend({
  markdownTokenName: "pageBreakToken",
  markdownTokenizer: {
    name: "pageBreakToken",
    level: "block",
    start: "<div",
    tokenize(src) {
      const match = src.match(/^<div(?:\s+style=["']page-break-after:\s*always;?["']|\s+data-page-break=["']true["'])\s*><\/div>(?:\r?\n|$)/i);
      if (!match) return undefined;
      return { type: "pageBreakToken", raw: match[0] };
    },
  },
  parseMarkdown: () => ({ type: "pageBreak" }),
  renderMarkdown: () => '<div data-page-break="true"></div>',
});

const replaced = new Set([
  "bold", "italic", "strike", "code", "underline", "subscript", "superscript",
  "highlight", "table", "image", "paragraph", "pageBreak",
]);

const manager = new MarkdownManager({
  extensions: [
    ...docxExtensions.filter((extension) => !replaced.has(extension.name)),
    MarkdownBold,
    MarkdownItalic,
    MarkdownStrike,
    MarkdownCode,
    MarkdownUnderline,
    MarkdownSubscript,
    MarkdownSuperscript,
    MarkdownHighlight,
    MarkdownTable,
    MarkdownImage,
    MarkdownParagraph,
    MarkdownPageBreak,
    MathBlockToken,
    MathInlineToken,
    FootnoteReferenceToken,
    ProtectedBlockToken,
    HeadingTokenBridge,
    ListTokenBridge,
    TaskListTokenBridge,
    CodeTokenBridge,
    HrTokenBridge,
    BlockquoteTokenBridge,
    Markdown,
  ],
});

export function parseMacDownMarkdown(markdown) {
  return assignOrderedReferences(manager.parse(markdown));
}

export function generateMacDownMarkdown(json) {
  return manager.serialize(json)
    .replace(/^(\s*- )☑ /gm, "$1[x] ")
    .replace(/^(\s*- )☐ /gm, "$1[ ] ");
}
