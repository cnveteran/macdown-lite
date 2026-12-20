import { compileDocument } from "@docen/docx";
import { projectDocumentOptions } from "@docen/docx/layout";
import {
  browserFontMetrics,
  familyOfSlot,
  gridPadOf,
  isCjkCodeUnit,
  justifiedIntervals,
  layoutFlowSections,
  leaferBaselinePadPx,
  lineBaselineDepthPx,
  lineOriginXPx,
  tableGridOf,
  TextMeasurer,
  vertAlignBaselineShiftPx,
  vertAlignedSizePx,
} from "@docen/layout";
import { layFurnitureSections } from "../node_modules/@docen/editor/dist/document/canvas/stage.mjs";

function pageInsets(flow, furniture, laid) {
  if (!furniture || !laid) return undefined;
  const topMargin = flow.contentTopPx;
  const bottomMargin = flow.pageHeightPx - flow.contentTopPx - flow.contentHeightPx;
  const headerDistance = furniture.headerDistancePx ?? 48;
  const footerDistance = furniture.footerDistancePx ?? 48;
  const height = (kind, slot) => laid[kind]?.[slot]?.heightPx;
  const inset = (headerPx, footerPx) => {
    const top = Math.max(0, headerDistance + (headerPx ?? 0) - topMargin);
    const bottom = Math.max(0, footerDistance + (footerPx ?? 0) - bottomMargin);
    return top > 0 || bottom > 0 ? { topPx: Math.round(top), bottomPx: Math.round(bottom) } : undefined;
  };
  const fallback = inset(height("header", 0), height("footer", 0));
  if (!fallback) return undefined;
  const output = { default: fallback };
  if (furniture.titlePage) {
    output.first = inset(height("header", 1) ?? height("header", 0), height("footer", 1) ?? height("footer", 0));
  }
  if (furniture.evenAndOddHeaders) {
    output.even = inset(height("header", 2) ?? height("header", 0), height("footer", 2) ?? height("footer", 0));
    output.odd = fallback;
  }
  return output;
}

export function computePrintLayout(json) {
  const { sections, background } = projectDocumentOptions(compileDocument(json));
  const stageSections = sections.map((section) => ({ ...section }));
  const furniture = layFurnitureSections(stageSections, browserFontMetrics);
  stageSections.forEach((section, index) => { section.furnitureLaid = furniture[index]; });
  const flowSections = stageSections.map((section) => ({
    blocks: section.blocks,
    ...(section.type === "continuous" ? { type: section.type } : {}),
    opts: {
      ...section.flow,
      columns: section.columns,
      footnoteDefinitions: section.footnoteDefinitions,
      endnoteDefinitions: section.endnoteDefinitions,
      ...(pageInsets(section.flow, section.furniture, section.furnitureLaid)
        ? { pageInsets: pageInsets(section.flow, section.furniture, section.furnitureLaid) }
        : {}),
    },
  }));
  const { pages, sectionOfPage } = layoutFlowSections(flowSections, new TextMeasurer(browserFontMetrics));
  return { pages, sectionOfPage, sections: stageSections, background };
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
}

function px(value) {
  return `${(Number(value) || 0).toFixed(2)}px`;
}

function box(x, y, width, height) {
  return `left:${px(x)};top:${px(y)};width:${px(Math.max(0, width))};height:${px(Math.max(0, height))};`;
}

function fontFamily(style, text) {
  return familyOfSlot(style.family, isCjkCodeUnit(text, 0)) || "serif";
}

function textSpan(text, inline, item, line, x, y, context, interval) {
  const style = inline.style;
  const size = vertAlignedSizePx(style);
  const ownY = y + lineBaselineDepthPx(line, size) - leaferBaselinePadPx(size)
    + (item.rubyLiftPx ?? 0) + vertAlignBaselineShiftPx(style);
  const label = inline.field === "page" ? String(context.pageIndex + 1)
    : inline.field === "numPages" ? String(context.pageCount) : item.text;
  const width = interval ?? item.widthPx;
  const background = style.highlight ? "#fff2a8" : style.shadingFill ? `#${style.shadingFill}` : "";
  const decoration = [style.underline ? "underline" : "", style.strikethrough ? "line-through" : ""].filter(Boolean).join(" ");
  const css = [
    box(x + item.xPx, ownY, width, Math.max(1, line.heightPx)),
    `font-family:${fontFamily(style, item.text)};`,
    `font-size:${px(size)};`,
    `line-height:${px(size)};`,
    `font-weight:${style.bold ? 700 : 400};`,
    `font-style:${style.italic ? "italic" : "normal"};`,
    `color:${style.color ? `#${style.color}` : "#1b1b1b"};`,
    decoration ? `text-decoration:${decoration};` : "",
    background ? `background:${background};` : "",
    style.letterSpacingPx ? `letter-spacing:${px(style.letterSpacingPx)};` : "",
    interval != null ? "text-align:justify;text-justify:inter-ideograph;text-align-last:left;" : "",
  ].filter(Boolean).join("");
  return `<span class="run" style="${css}">${escapeHTML(label)}</span>`;
}

function renderParagraph(paragraph, x, y, context) {
  let output = [];
  if (paragraph.shadingFill) {
    output.push(`<div class="shape" style="${box(x, y, context.width, paragraph.heightPx)}background:#${paragraph.shadingFill}"></div>`);
  }
  for (const line of paragraph.lines || []) {
    const lineY = y + line.yPx;
    const lineX = x + lineOriginXPx(paragraph, line);
    const pad = gridPadOf(line);
    const intervals = justifiedIntervals(line);
    for (const [index, item] of (line.items || []).entries()) {
      const inline = paragraph.inline[item.inlineIndex];
      if (!inline) continue;
      const interval = intervals ? intervals[index] - item.xPx : undefined;
      if (item.kind === "text" && inline.kind === "text") {
        output.push(textSpan(item.text, inline, item, line, lineX, lineY, context, interval));
      } else if (item.kind === "picture" && inline.kind === "picture" && inline.src) {
        const pictureY = lineY + lineBaselineDepthPx(line) - item.heightPx;
        output.push(`<img class="picture" src="${escapeHTML(inline.src)}" style="${box(lineX + item.xPx, pictureY, item.widthPx, item.heightPx)}" alt="">`);
      } else if (item.kind === "math") {
        output.push(`<span class="run math" style="${box(lineX + item.xPx, lineY + pad, item.widthPx, item.heightPx)}">${escapeHTML(item.label)}</span>`);
      }
    }
  }
  return output.join("");
}

function renderTable(table, x, y, context) {
  const originX = x + (table.offsetXPx ?? 0);
  const grid = tableGridOf(table);
  const output = [];
  for (const placement of grid.cells) {
    const left = originX + grid.colX[placement.col];
    const top = y + grid.rowY[placement.row];
    const width = grid.colX[placement.col + placement.spanW] - grid.colX[placement.col];
    const height = grid.rowY[placement.row + placement.spanH] - grid.rowY[placement.row];
    const fill = placement.cell.fill ? `#${placement.cell.fill}` : "transparent";
    output.push(`<div class="cell" style="${box(left, top, width, height)}background:${fill}"></div>`);
    const content = placement.cell.stack.map((item) => renderBlock(
      item.block,
      originX + placement.contentXPx,
      y + placement.contentYPx + item.yPx,
      { ...context, width: placement.cell.innerWidthPx },
    )).join("");
    output.push(content);
  }
  return output.join("");
}

function renderBlock(block, x, y, context) {
  switch (block.kind) {
    case "paragraph": return renderParagraph(block, x, y, context);
    case "table": return renderTable(block, x, y, context);
    case "group": return block.children.map((child) => renderBlock(child.block, x, y + child.yPx, context)).join("");
    case "placeholder": return `<div class="placeholder" style="${box(x, y, 240, block.heightPx)}">${escapeHTML(block.label || "Unsupported content")}</div>`;
    default: return "";
  }
}

function renderFurniture(section, pageIndex, kind, pageCount) {
  const furniture = section.furniture;
  const laid = section.furnitureLaid;
  if (!furniture || !laid) return "";
  let slot = 0;
  if (furniture.titlePage && pageIndex === 0) slot = 1;
  else if (furniture.evenAndOddHeaders && pageIndex % 2 === 1) slot = 2;
  const selected = laid[kind]?.[slot] || laid[kind]?.[0];
  if (!selected) return "";
  const flow = section.flow;
  const y = kind === "header"
    ? (furniture.headerDistancePx ?? 48)
    : flow.pageHeightPx - (furniture.footerDistancePx ?? 48) - selected.heightPx;
  const context = { pageIndex, pageCount, width: flow.contentWidthPx };
  return selected.stack.map((item) => renderBlock(item.block, flow.contentLeftPx, y + item.yPx, context)).join("");
}

export function printHTML(json) {
  const layout = computePrintLayout(json);
  const pageCount = layout.pages.length;
  const firstSection = layout.sections[layout.sectionOfPage[0] ?? 0] || layout.sections[0];
  const pages = layout.pages.map((page, pageIndex) => {
    const section = layout.sections[layout.sectionOfPage[pageIndex] ?? 0] || layout.sections[0];
    const flow = section.flow;
    const context = { pageIndex, pageCount, width: flow.contentWidthPx };
    const body = page.items.map((item) => renderBlock(
      item.block,
      flow.contentLeftPx + (item.xPx ?? 0),
      flow.contentTopPx + item.yPx,
      context,
    )).join("");
    const footnotes = page.footnotes?.items?.map((item) => renderBlock(
      item.block,
      flow.contentLeftPx,
      flow.contentTopPx + page.footnotes.yPx + item.yPx,
      context,
    )).join("") || "";
    const header = renderFurniture(section, pageIndex, "header", pageCount);
    const footer = renderFurniture(section, pageIndex, "footer", pageCount);
    return `<section class="page" style="width:${px(flow.pageWidthPx)};height:${px(flow.pageHeightPx)}">${header}${body}${footnotes}${footer}</section>`;
  }).join("");
  const paperWidth = firstSection.flow.pageWidthPx * 72 / 96;
  const paperHeight = firstSection.flow.pageHeightPx * 72 / 96;
  return {
    paperWidth,
    paperHeight,
    pageCount,
    html: `<!doctype html><html><head><meta charset="utf-8"><style>
      @page { size: ${px(firstSection.flow.pageWidthPx)} ${px(firstSection.flow.pageHeightPx)}; margin: 0; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; background: white; }
      .page { position: relative; overflow: hidden; background: white; break-after: page; page-break-after: always; }
      .page:last-child { break-after: auto; page-break-after: auto; }
      .run, .picture, .shape, .cell, .placeholder { position: absolute; }
      .run { white-space: pre; overflow: visible; padding: 0; margin: 0; }
      .picture { object-fit: fill; }
      .cell { border: .65px solid #7f7f7f; }
      .math { border: 1px dashed #9aa6be; color: #5b6675; text-align: center; }
      .placeholder { border: 1px solid #bbb; color: #777; font: 12px -apple-system; }
      @media print { html, body { width: auto; height: auto; } }
    </style></head><body>${pages}</body></html>`,
  };
}
