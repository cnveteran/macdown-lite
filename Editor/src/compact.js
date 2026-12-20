function installStyle(shadowRoot, id, css) {
  if (!shadowRoot || shadowRoot.querySelector(`#${id}`)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  shadowRoot.append(style);
}

export function enableCompactMode(element) {
  const root = element.shadowRoot;
  installStyle(root, "macdown-compact", `
    [part="header"], [part="ribbon"], [part="status"] { display: none !important; }
  `);
  const workspace = root?.querySelector("docen-workspace");
  installStyle(workspace?.shadowRoot, "macdown-compact-workspace", `
    [part="header"], [part="ribbon"], [part="status"],
    [part="task-pane-start"], [part="task-pane-end"] { display: none !important; }
    [part="content"], [part="canvas"] { width: 100%; min-width: 0; }
    [part="canvas"] { background: transparent; }
  `);
}
