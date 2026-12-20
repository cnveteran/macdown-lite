function paragraphStyle(json, id) {
  return json.attrs?.styles?.paragraphStyles?.find((style) => style.id === id);
}

function setFont(style, eastAsia, latin, size, color) {
  style.run = {
    ...style.run,
    font: { ascii: latin, hAnsi: latin, eastAsia },
    size,
    sizeComplexScript: size,
    ...(color ? { color } : {}),
  };
}

export function applyDocumentStyle(json, preset = "chinese-report") {
  const normal = paragraphStyle(json, "Normal");
  if (!normal) return json;
  const modern = preset === "modern";
  setFont(normal, modern ? "PingFang SC" : "Songti SC", modern ? "Avenir Next" : "Times New Roman", modern ? 11.5 : 12);
  normal.paragraph = {
    ...normal.paragraph,
    alignment: modern ? "left" : "both",
    indent: modern ? undefined : { firstLine: 480 },
    spacing: modern ? { after: 120, line: 320, lineRule: "auto" } : { after: 0, line: 360, lineRule: "auto" },
    widowControl: true,
  };

  const sizes = { Heading1: 20, Heading2: 16, Heading3: 14, Heading4: 12, Heading5: 12, Heading6: 12 };
  for (const [id, size] of Object.entries(sizes)) {
    const heading = paragraphStyle(json, id);
    if (!heading) continue;
    setFont(heading, modern ? "PingFang SC" : "Heiti SC", modern ? "Avenir Next" : "Arial", size, modern ? "202124" : "2F5496");
    heading.paragraph = {
      ...heading.paragraph,
      alignment: "left",
      indent: { firstLine: 0, left: 0, right: 0 },
      keepNext: true,
      keepLines: true,
      spacing: id === "Heading1"
        ? { before: 240, after: 200, line: 280, lineRule: "auto" }
        : { before: 240, after: 120, line: 280, lineRule: "auto" },
    };
  }

  const list = paragraphStyle(json, "ListParagraph");
  if (list) list.paragraph = { ...list.paragraph, indent: { left: 720, firstLine: 0 } };
  return json;
}
