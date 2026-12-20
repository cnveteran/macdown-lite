import { Extension } from "@tiptap/core";
import { latexToOmml } from "@quirekit/math-omml";

export function isProtectedRawText(value) {
  return /^(?:\$[\s\S]+\$|\\\([\s\S]+\\\)|\\\[[\s\S]+\\\])$/.test(value)
    || /^\[\^[^\]]+\]$/.test(value)
    || /^\[\^[^\]]+\]:/.test(value)
    || value === "[TOC]";
}

function protectedText(text, helpers) {
  return helpers.applyMark("code", [helpers.createTextNode(text)], { raw: true });
}

export const MathInlineToken = Extension.create({
  name: "mathInlineToken",
  markdownTokenName: "mathInline",
  markdownTokenizer: {
    name: "mathInline",
    level: "inline",
    start(src) {
      const dollar = src.indexOf("$");
      const bracket = src.indexOf("\\(");
      if (dollar < 0) return bracket;
      if (bracket < 0) return dollar;
      return Math.min(dollar, bracket);
    },
    tokenize(src) {
      let match;
      if (src.startsWith("\\(")) match = src.match(/^\\\([\s\S]+?\\\)/);
      else if (src.startsWith("$") && !src.startsWith("$$")) {
        match = src.match(/^\$(?!\s)(?:\\.|[^$\\])*?(?<!\s)\$(?!\d)/);
      }
      if (!match) return undefined;
      return { type: "mathInline", raw: match[0], text: match[0] };
    },
  },
  parseMarkdown: (token, helpers) => protectedText(token.raw, helpers),
});

export const MathBlockToken = Extension.create({
  name: "mathBlockToken",
  markdownTokenName: "mathBlock",
  markdownTokenizer: {
    name: "mathBlock",
    level: "block",
    start(src) {
      const match = src.match(/(?:^|\n)(?:\$\$|\\\[(?!\^))/);
      if (!match || match.index == null) return -1;
      return match.index + (match[0].startsWith("\n") ? 1 : 0);
    },
    tokenize(src) {
      const match = src.startsWith("$$")
        ? src.match(/^\$\$[\t ]*\r?\n?[\s\S]*?\$\$(?:\r?\n|$)/)
        : src.startsWith("\\[")
          ? src.match(/^\\\[[\t ]*\r?\n?[\s\S]*?\\\](?:\r?\n|$)/)
          : undefined;
      if (!match) return undefined;
      return { type: "mathBlock", raw: match[0], text: match[0].trim() };
    },
  },
  parseMarkdown: (token, helpers) => ({
    type: "paragraph",
    attrs: { alignment: "center" },
    content: [helpers.createTextNode(token.text, [{ type: "code", attrs: { raw: true } }])],
  }),
});

export const FootnoteReferenceToken = Extension.create({
  name: "footnoteReferenceToken",
  markdownTokenName: "footnoteReference",
  markdownTokenizer: {
    name: "footnoteReference",
    level: "inline",
    start: "[^",
    tokenize(src) {
      const match = src.match(/^\[\^[^\]]+\]/);
      return match ? { type: "footnoteReference", raw: match[0] } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => protectedText(token.raw, helpers),
});

export const ProtectedBlockToken = Extension.create({
  name: "protectedBlockToken",
  markdownTokenName: "protectedBlock",
  markdownTokenizer: {
    name: "protectedBlock",
    level: "block",
    start(src) {
      const match = src.match(/(?:^|\n)(?:\[\^[^\]]+\]:|\[TOC\])/i);
      if (!match || match.index == null) return -1;
      return match.index + (match[0].startsWith("\n") ? 1 : 0);
    },
    tokenize(src) {
      const match = src.startsWith("[TOC]")
        ? src.match(/^\[TOC\](?:\r?\n|$)/i)
        : src.startsWith("[^")
          ? src.match(/^\[\^[^\]]+\]:[^\n]*(?:\r?\n|$)/)
          : undefined;
      if (!match) return undefined;
      return { type: "protectedBlock", raw: match[0], text: match[0].trimEnd() };
    },
  },
  parseMarkdown: (token, helpers) => ({
    type: "paragraph",
    content: [helpers.createTextNode(token.text, [{ type: "code", attrs: { raw: true } }])],
  }),
});

function latexParts(raw) {
  if (raw.startsWith("$$") && raw.endsWith("$$")) return { latex: raw.slice(2, -2).trim(), display: true };
  if (raw.startsWith("\\[") && raw.endsWith("\\]")) return { latex: raw.slice(2, -2).trim(), display: true };
  if (raw.startsWith("\\(") && raw.endsWith("\\)")) return { latex: raw.slice(2, -2).trim(), display: false };
  if (raw.startsWith("$") && raw.endsWith("$")) return { latex: raw.slice(1, -1).trim(), display: false };
  return null;
}

function isCodeMath(node) {
  return node.type === "text"
    && node.marks?.some((mark) => mark.type === "code")
    && latexParts(node.text || "") !== null;
}

export async function withNativeMath(json) {
  const copy = structuredClone(json);
  const visit = async (node) => {
    if (isCodeMath(node)) {
      const { latex, display } = latexParts(node.text);
      const result = latexToOmml(latex, { display });
      if (result.ok) {
        for (const key of Object.keys(node)) delete node[key];
        Object.assign(node, {
          type: "inlinePassthrough",
          attrs: { data: JSON.stringify({ rawXml: result.xml }) },
        });
      }
      return;
    }
    for (const child of node.content || []) await visit(child);
  };
  await visit(copy);
  return copy;
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function withEmbeddedImages(json, demoBase = "") {
  const copy = structuredClone(json);
  const visit = async (node) => {
    if (node.type === "image" && node.attrs?.src && !/^(?:data:|https?:|mdview:)/.test(node.attrs.src)) {
      try {
        const response = await fetch(demoBase + node.attrs.src);
        if (response.ok) node.attrs.src = await blobToDataURL(await response.blob());
      } catch {
        // Keep the original source when an image is unavailable.
      }
    }
    for (const child of node.content || []) await visit(child);
  };
  await visit(copy);
  return copy;
}
