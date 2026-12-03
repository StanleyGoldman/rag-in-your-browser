// Builds the Lab into dist/: `node build.mjs` once, `node build.mjs --serve`
// to serve dist/ on http://localhost:8000, rebuilding when a file under src/
// that lab.js or lab.css imports changes (index.html and shell.css are copied
// on each rebuild, not watched).
//
// dist/
//   lab.js     src/index.ts bundled with Transformers.js (esbuild, ESM, minified)
//   lab.css    src/lab.css
//   fonts/     the IBM Plex faces lab.css names (src/fonts/), with their OFL licence
//   index.html the page for `make serve`, with shell.css (the blog's site.css, in part)
//   ort/       ONNX Runtime's WebAssembly: the .asyncify factory and its .wasm
//
// Transformers.js imports "onnxruntime-web/webgpu" and "onnxruntime-common".
// Both resolve to onnxruntime-web's ort.webgpu.min.mjs, which carries
// onnxruntime-common inside it, so the two share one Tensor class. npm's
// default for "onnxruntime-web/webgpu" is ort.webgpu.bundle.min.mjs, which
// also embeds the factory; the Lab names the factory's URL (src/lab.ts,
// wasmPaths), so that copy would be dead weight.
//
// ONNX Runtime loads the factory by import() and the .wasm by fetch at run
// time, from ort/ beside lab.js. The factory ships as .js: nginx has no type
// for .mjs, and a module served with the wrong type fails to import.

import { copyFile, mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { labVersion } from "./release.mjs";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const ORT_DIST = at("./node_modules/onnxruntime-web/dist/");
const ORT = `${ORT_DIST}ort.webgpu.min.mjs`;
const OUT = at("./dist/");

/** Copied as they are: [from, to under dist/]. */
const COPIES = [
  [at("./index.html"), "index.html"],
  [at("./src/shell.css"), "shell.css"],
  // The OFL asks for the licence beside the fonts; esbuild copies the fonts themselves.
  [at("./src/fonts/LICENSE.txt"), "fonts/LICENSE.txt"],
  [`${ORT_DIST}ort-wasm-simd-threaded.asyncify.mjs`, "ort/ort-wasm-simd-threaded.asyncify.js"],
  [`${ORT_DIST}ort-wasm-simd-threaded.asyncify.wasm`, "ort/ort-wasm-simd-threaded.asyncify.wasm"],
];

const onnxRuntime = {
  name: "onnx-runtime",
  setup(build) {
    build.onResolve({ filter: /^onnxruntime-(web\/webgpu|common)$/ }, () => ({ path: ORT }));
  },
};

const copies = {
  name: "copies",
  setup(build) {
    build.onEnd(async () => {
      for (const [from, to] of COPIES) {
        await mkdir(dirname(`${OUT}${to}`), { recursive: true });
        await copyFile(from, `${OUT}${to}`);
      }
    });
  },
};

const options = {
  entryPoints: [
    { in: at("./src/index.ts"), out: "lab" },
    { in: at("./src/lab.css"), out: "lab" },
  ],
  outdir: OUT,
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  // lab.css's fonts, copied to fonts/ under their own names: lab.css names them by relative URL.
  loader: { ".woff2": "file" },
  assetNames: "fonts/[name]",
  logLevel: "info",
  // src/version.ts reads it: "1.2.3" in a build of tag v1.2.3 (release.mjs says the rest).
  define: { __LAB_VERSION__: JSON.stringify(labVersion(at("."), process.env)) },
  plugins: [onnxRuntime, copies],
};
// PROTOTYPE (prototype/lab-layout): `--prototype` adds the layout prototype (src/prototype/) and serves on 8010.
const PROTOTYPE = process.argv.includes("--prototype");
if (PROTOTYPE) {
  options.entryPoints.push({ in: at("./src/prototype/main.ts"), out: "prototype" }, { in: at("./src/prototype/prototype.css"), out: "prototype" });
  COPIES.push([at("./prototype.html"), "prototype.html"]);
}
await rm(OUT, { recursive: true, force: true });
if (process.argv.includes("--serve")) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: OUT, port: PROTOTYPE ? 8010 : 8000 });
  console.log(PROTOTYPE ? `PROTOTYPE: http://localhost:${port}/prototype.html?variant=A (B, C; ← and → switch)` : `The Lab: http://localhost:${port}/`);
} else {
  await esbuild.build(options);
}
