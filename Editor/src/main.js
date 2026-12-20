import { applyTheme, registerComponents } from "@docen/editor";
import { decodeDocument, documentOutline, documentStatistics, encodeDocument } from "./codec.js";
import { enableCompactMode } from "./compact.js";
import { applyDocumentStyle } from "./styles.js";
import { generateDOCX } from "@docen/docx";
import { withEmbeddedImages, withNativeMath } from "./math.js";
import { computePrintLayout, printHTML } from "./print-model.js";

registerComponents();

const documentElement = document.getElementById("document");
const fatalError = document.getElementById("fatal-error");
let readyResolve;
let readyReject;
let originalMetadata = {};
let hadFrontMatter = false;
let revision = 0;
// Opening a document must never look like a user edit to NSDocument.
let suppressChanges = true;
let changeTimer;
let layoutTimer;

const ready = new Promise((resolve, reject) => {
  readyResolve = resolve;
  readyReject = reject;
});

function reportError(error) {
  const message = error instanceof Error ? error.stack || error.message : String(error);
  console.error(message);
  window.__macdownLastError = message;
  window.webkit?.messageHandlers?.editorError?.postMessage({ message });
}

window.addEventListener("error", (event) => reportError(event.error || event.message));
window.addEventListener("unhandledrejection", (event) => reportError(event.reason));

function postMessage(type, detail = {}) {
  const message = { type, ...detail };
  window.webkit?.messageHandlers?.macdown?.postMessage(message);
  window.__macdownEvents = window.__macdownEvents || [];
  window.__macdownEvents.push(message);
}

function snapshot(revisionValue = revision) {
  const json = documentElement.getJSON();
  return {
    revision: revisionValue,
    markdown: encodeDocument(json, originalMetadata, hadFrontMatter),
    outline: documentOutline(json),
    statistics: documentStatistics(json),
  };
}

function scheduleLayout() {
  clearTimeout(layoutTimer);
  layoutTimer = setTimeout(() => {
    try {
      const layout = computePrintLayout(documentElement.getJSON());
      postMessage("layout", { pageCount: layout.pages.length, revision });
    } catch (error) {
      reportError(error);
    }
  }, 450);
}

documentElement.addEventListener("docen:ready", () => {
  enableCompactMode(documentElement);
  readyResolve();
  postMessage("ready");
}, { once: true });
documentElement.addEventListener("docen:save", (event) => event.preventDefault());
documentElement.addEventListener("docen:save-as", (event) => event.preventDefault());
documentElement.addEventListener("docen:open", (event) => event.preventDefault());
documentElement.addEventListener("docen:print", (event) => event.preventDefault());
documentElement.addEventListener("docen:change", () => {
  if (suppressChanges) return;
  revision += 1;
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => postMessage("change", snapshot()), 220);
  scheduleLayout();
});

window.MacDownEditor = {
  ready,

  async loadMarkdown(markdown, filename = "未命名文档.md") {
    suppressChanges = true;
    clearTimeout(changeTimer);
    documentElement.setAttribute("filename", filename);
    const decoded = decodeDocument(markdown);
    originalMetadata = decoded.metadata;
    hadFrontMatter = decoded.hadFrontMatter;
    documentElement.setJSON(decoded.json);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    revision = 0;
    postMessage("load", snapshot(0));
    scheduleLayout();
    suppressChanges = false;
    return true;
  },

  saveMarkdown() {
    return encodeDocument(documentElement.getJSON(), originalMetadata, hadFrontMatter);
  },

  snapshot,

  execute(name, value) {
    documentElement.shadowRoot?.dispatchEvent(new CustomEvent("command", {
      bubbles: true,
      composed: true,
      detail: { event: name, value },
    }));
  },

  getJSON() {
    return documentElement.getJSON();
  },

  setJSON(json) {
    documentElement.setJSON(json);
  },

  setEditable(editable) {
    documentElement.setAttribute("editable", editable ? "true" : "false");
  },

  setView(view) {
    documentElement.setAttribute("view", view === "web" ? "web" : "print");
  },

  setZoom(percent) {
    documentElement.setZoom(percent);
  },

  goToBlock(index) {
    const editor = documentElement.getEditor();
    const documentNode = editor?.state.doc;
    if (!editor || !documentNode || index < 0 || index >= documentNode.childCount) return;
    let headingOrdinal = 0;
    for (let child = 0; child < index; child += 1) {
      if (/^Heading[1-6]$/.test(String(documentNode.child(child).attrs?.heading || ""))) headingOrdinal += 1;
    }
    const outline = documentElement.shadowRoot?.querySelector("docen-outline");
    if (outline) {
      outline.dispatchEvent(new CustomEvent("outline:select", {
        bubbles: true,
        detail: { id: `h${headingOrdinal}` },
      }));
      return;
    }

    // Fallback for environments where the internal outline extension is absent.
    let position = 0;
    for (let child = 0; child < index; child += 1) position += documentNode.child(child).nodeSize;
    const node = documentNode.child(index);
    if (node.isTextblock) editor.chain().focus().setTextSelection(position + 1).run();
    else editor.chain().focus().setNodeSelection(position).run();
  },

  insertImage(src, alt = "") {
    documentElement.getEditor()?.chain().focus().insertContent({
      type: "image",
      attrs: { src, alt },
    }).run();
  },

  setDocumentStyle(style) {
    const editor = documentElement.getEditor();
    if (!editor) return;
    const json = documentElement.getJSON();
    applyDocumentStyle(json, style);
    originalMetadata = {
      ...originalMetadata,
      macdown: { ...originalMetadata.macdown, version: 1, style },
    };
    hadFrontMatter = true;
    editor.view.dispatch(editor.state.tr.setDocAttribute("styles", json.attrs.styles));
  },

  repaginate() {
    documentElement.repaginate();
  },

  async saveDOCX() {
    const demoBase = new URLSearchParams(window.location.search).has("demo") ? "/tests/" : "";
    const images = await withEmbeddedImages(documentElement.getJSON(), demoBase);
    const converted = await withNativeMath(images);
    const bytes = await generateDOCX(converted, { packer: { type: "uint8array" } });
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  },

  printHTML() {
    return printHTML(documentElement.getJSON());
  },
};

const dark = window.matchMedia("(prefers-color-scheme: dark)");
applyTheme(dark.matches ? "dark" : "light");
dark.addEventListener("change", (event) => applyTheme(event.matches ? "dark" : "light"));

if (new URLSearchParams(window.location.search).has("demo")) {
  try {
    const response = await fetch("/tests/word_demo.md");
    if (!response.ok) throw new Error(`Demo document failed: ${response.status}`);
    await window.MacDownEditor.loadMarkdown(await response.text(), "word_demo.md");
  } catch (error) {
    readyReject(error);
    fatalError.hidden = false;
    fatalError.textContent = String(error.stack || error);
    reportError(error);
  }
}
