import YAML from "yaml";
import {
  convertMillimetersToTwip,
  normalizeDocument,
} from "@docen/docx";
import { generateMacDownMarkdown, parseMacDownMarkdown } from "./markdown.js";
import { applyDocumentStyle } from "./styles.js";

const FRONT_MATTER = /^---[\t ]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[\t ]*(?:\r?\n|$)/;
const FIELD_PATTERN = /\{\{(PAGE|NUMPAGES)\}\}/g;

const PAPER = {
  A4: [210, 297],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
  A5: [148, 210],
};

function fieldNode(instruction) {
  return {
    type: "inlinePassthrough",
    attrs: { data: JSON.stringify({ simpleField: { instruction } }) },
  };
}

function expandFields(value) {
  if (Array.isArray(value)) return value.map(expandFields);
  if (!value || typeof value !== "object") return value;
  if (value.type === "text" && typeof value.text === "string") {
    const output = [];
    let last = 0;
    for (const match of value.text.matchAll(FIELD_PATTERN)) {
      const index = match.index ?? 0;
      if (index > last) output.push({ ...value, text: value.text.slice(last, index) });
      output.push({ ...fieldNode(match[1]), ...(value.marks ? { marks: value.marks } : {}) });
      last = index + match[0].length;
    }
    if (!output.length) return value;
    if (last < value.text.length) output.push({ ...value, text: value.text.slice(last) });
    return output;
  }
  const copy = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, expandFields(child)]));
  if (Array.isArray(copy.content)) copy.content = copy.content.flat();
  return copy;
}

function collapseFields(value) {
  if (Array.isArray(value)) return value.map(collapseFields);
  if (!value || typeof value !== "object") return value;
  if (value.type === "inlinePassthrough") {
    try {
      const instruction = JSON.parse(value.attrs?.data || "{}").simpleField?.instruction;
      if (instruction === "PAGE" || instruction === "NUMPAGES") {
        return { type: "text", text: `{{${instruction}}}` };
      }
    } catch {
      return value;
    }
  }
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, collapseFields(child)]));
}

function storyFromMarkdown(markdown) {
  if (!markdown || typeof markdown !== "string") return undefined;
  const document = parseMacDownMarkdown(markdown);
  return expandFields(document.content || []);
}

function storyToMarkdown(blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) return undefined;
  const content = collapseFields(blocks);
  return generateMacDownMarkdown({ type: "doc", content }).trim();
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function pageFromConfig(page = {}) {
  const size = PAPER[page.size] || PAPER.A4;
  const margins = page.margins || {};
  const margin = (value, fallback) => convertMillimetersToTwip((finiteNumber(value) ?? fallback) * 10);
  return {
    pageSize: {
      width: convertMillimetersToTwip(size[0]),
      height: convertMillimetersToTwip(size[1]),
      orientation: page.orientation === "landscape" ? "landscape" : "portrait",
    },
    pageMargin: {
      top: margin(margins.top, 2.54),
      right: margin(margins.right, 3.17),
      bottom: margin(margins.bottom, 2.54),
      left: margin(margins.left, 3.17),
    },
    ...(page.differentFirst ? { titlePage: true } : {}),
  };
}

function twipsToCentimeters(value, fallback) {
  return Math.round(((Number(value) || fallback) * 2.54 / 1440) * 100) / 100;
}

function pageToConfig(sectionProperties = {}, documentExtras = {}) {
  const size = sectionProperties.pageSize || {};
  const margins = sectionProperties.pageMargin || {};
  const width = twipsToCentimeters(size.width, 11906);
  const height = twipsToCentimeters(size.height, 16838);
  const knownSize = Object.entries(PAPER).find(([, dimensions]) => {
    const expectedWidth = Math.round(dimensions[0] / 10 * 100) / 100;
    const expectedHeight = Math.round(dimensions[1] / 10 * 100) / 100;
    return Math.abs(width - expectedWidth) < 0.1 && Math.abs(height - expectedHeight) < 0.1;
  });
  return {
    size: knownSize?.[0] || "Custom",
    ...(knownSize ? {} : { width, height }),
    orientation: size.orientation === "landscape" ? "landscape" : "portrait",
    margins: {
      top: twipsToCentimeters(margins.top, 1440),
      right: twipsToCentimeters(margins.right, 1797),
      bottom: twipsToCentimeters(margins.bottom, 1440),
      left: twipsToCentimeters(margins.left, 1797),
    },
    ...(sectionProperties.titlePage ? { differentFirst: true } : {}),
    ...(documentExtras.settings?.evenAndOddHeaders ? { oddEven: true } : {}),
  };
}

function splitFrontMatter(markdown) {
  const source = String(markdown || "").replace(/^\uFEFF/, "");
  const match = source.match(FRONT_MATTER);
  if (!match) return { metadata: {}, body: source, hadFrontMatter: false };
  const metadata = YAML.parse(match[1]) || {};
  return {
    metadata: typeof metadata === "object" && !Array.isArray(metadata) ? metadata : {},
    body: source.slice(match[0].length),
    hadFrontMatter: true,
  };
}

export function decodeDocument(markdown) {
  const { metadata, body, hadFrontMatter } = splitFrontMatter(markdown);
  const config = metadata.macdown || {};
  const json = normalizeDocument(parseMacDownMarkdown(body));
  json.attrs = json.attrs || {};
  if (config.page) {
    json.attrs.sectionProperties = pageFromConfig(config.page);
    json.attrs.documentExtras = {
      ...json.attrs.documentExtras,
      settings: json.attrs.documentExtras?.settings || {},
    };
  }
  if (config.page?.oddEven) {
    json.attrs.documentExtras = {
      ...json.attrs.documentExtras,
      settings: { ...json.attrs.documentExtras?.settings, evenAndOddHeaders: true },
    };
  }
  if (config.headers) {
    json.attrs.sectionHeaders = Object.fromEntries(
      ["default", "first", "even"]
        .map((slot) => [slot, storyFromMarkdown(config.headers[slot])])
        .filter(([, story]) => story !== undefined),
    );
  }
  if (config.footers) {
    json.attrs.sectionFooters = Object.fromEntries(
      ["default", "first", "even"]
        .map((slot) => [slot, storyFromMarkdown(config.footers[slot])])
        .filter(([, story]) => story !== undefined),
    );
  }
  applyDocumentStyle(json, config.style || "chinese-report");
  return { json, metadata, hadFrontMatter };
}

export function encodeDocument(json, originalMetadata = {}, hadFrontMatter = false) {
  const attrs = json.attrs || {};
  const metadata = structuredClone(originalMetadata || {});
  const previous = metadata.macdown || {};
  const hasFurniture = ["sectionHeaders", "sectionFooters"].some((key) => {
    const group = attrs[key];
    return group && Object.values(group).some((story) => Array.isArray(story) && story.length);
  });
  const shouldStore = hadFrontMatter && metadata.macdown
    || attrs.sectionProperties
    || hasFurniture
    || previous.style;

  if (shouldStore) {
    const macdown = { version: 1 };
    if (previous.style || attrs.sectionProperties || hadFrontMatter) {
      macdown.style = previous.style || "chinese-report";
    }
    if (attrs.sectionProperties || previous.page) {
      macdown.page = pageToConfig(attrs.sectionProperties, attrs.documentExtras);
    }
    const headers = Object.fromEntries(
      ["default", "first", "even"]
        .map((slot) => [slot, storyToMarkdown(attrs.sectionHeaders?.[slot])])
        .filter(([, story]) => story !== undefined),
    );
    const footers = Object.fromEntries(
      ["default", "first", "even"]
        .map((slot) => [slot, storyToMarkdown(attrs.sectionFooters?.[slot])])
        .filter(([, story]) => story !== undefined),
    );
    if (Object.keys(headers).length) macdown.headers = headers;
    if (Object.keys(footers).length) macdown.footers = footers;
    metadata.macdown = macdown;
  }

  const body = generateMacDownMarkdown(json).trimEnd();
  if (!Object.keys(metadata).length) return `${body}\n`;
  return `---\n${YAML.stringify(metadata).trimEnd()}\n---\n\n${body}\n`;
}

export function documentOutline(json) {
  const outline = [];
  for (const [index, block] of (json.content || []).entries()) {
    const match = String(block.attrs?.heading || "").match(/Heading([1-6])/);
    if (!match) continue;
    const text = (block.content || []).filter((child) => child.type === "text").map((child) => child.text).join("");
    outline.push({ index, level: Number(match[1]), text });
  }
  return outline;
}

export function documentStatistics(json) {
  const text = [];
  const visit = (node) => {
    if (node.type === "text") text.push(node.text || "");
    for (const child of node.content || []) visit(child);
  };
  visit(json);
  const value = text.join("");
  const cjk = value.match(/[\u3400-\u9fff]/g)?.length || 0;
  const latinWords = value.replace(/[\u3400-\u9fff]/g, " ").match(/[\p{L}\p{N}]+/gu)?.length || 0;
  return { characters: value.replace(/\s/g, "").length, words: cjk + latinWords };
}
