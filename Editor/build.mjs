import { build } from "esbuild";
import { cp, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(root, "../Resources/editor");

await mkdir(output, { recursive: true });
const rawSvg = {
  name: "raw-svg",
  setup(buildContext) {
    buildContext.onResolve({ filter: /\.svg\?raw$/ }, async (args) => {
      const resolved = await buildContext.resolve(args.path.slice(0, -4), {
        resolveDir: args.resolveDir,
        kind: args.kind,
      });
      if (resolved.errors.length) return { errors: resolved.errors };
      return { path: resolved.path, namespace: "raw-svg" };
    });
    buildContext.onLoad({ filter: /\.svg$/, namespace: "raw-svg" }, async (args) => ({
      contents: await readFile(args.path, "utf8"),
      loader: "text",
    }));
  },
};
const browserZlib = {
  name: "browser-zlib",
  setup(buildContext) {
    buildContext.onResolve({ filter: /^node:zlib$/ }, () => ({
      path: "node:zlib",
      namespace: "browser-zlib",
    }));
    buildContext.onLoad({ filter: /.*/, namespace: "browser-zlib" }, () => ({
      contents: "export {};",
      loader: "js",
    }));
  },
};
const docenCompatibility = {
  name: "docen-compatibility",
  setup(buildContext) {
    buildContext.onLoad({ filter: /@docen\/docx\/dist\/extensions\/marks\.mjs$/ }, async (args) => {
      let contents = await readFile(args.path, "utf8");
      contents = contents.replace(
        'name: "code",\n\tparseHTML()',
        'name: "code",\n\taddAttributes() { return { raw: { default: null, rendered: false } }; },\n\tparseHTML()',
      );
      return { contents, loader: "js" };
    });
  },
};

await build({
  entryPoints: [resolve(root, "src/main.js")],
  outfile: resolve(output, "editor.js"),
  bundle: true,
  minify: true,
  sourcemap: false,
  format: "esm",
  platform: "browser",
  target: ["safari16"],
  plugins: [rawSvg, browserZlib, docenCompatibility],
  logLevel: "info",
});
await cp(resolve(root, "src/index.html"), resolve(output, "index.html"));
await cp(resolve(root, "src/editor.css"), resolve(output, "editor.css"));
