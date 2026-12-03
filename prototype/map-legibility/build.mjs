// PROTOTYPE, throw away. Serves the map-legibility prototype on
// http://localhost:8050/, rebuilding when its sources change. Separate from
// build.mjs so the Lab's build and `make check` never see it.
//
// prototype/map-legibility/build/ (gitignored) holds:
//   index.html  the Lab's page, loading proto.js and proto.css
//   proto.js    main.ts: the Lab on the fake runtime, plus the variants (labels and pick)
//   proto.css   the Lab's styles and the prototype's
//   shell.css, fonts/, ort/   as in dist/
//   models/     a link to ~/Downloads/all-minilm-l6-v2, for real embeddings on WASM
import { copyFile, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const OUT = at("./build/");
const ORT_DIST = at("../../node_modules/onnxruntime-web/dist/");
const MODEL = process.env.MINILM ?? `${homedir()}/Downloads/all-minilm-l6-v2`;
const PORT = Number(process.env.PORT ?? 8050);

await rm(OUT, { recursive: true, force: true });
await mkdir(`${OUT}ort`, { recursive: true });
await mkdir(`${OUT}models`, { recursive: true });
await symlink(MODEL, `${OUT}models/all-minilm-l6-v2`);
await copyFile(at("../../src/shell.css"), `${OUT}shell.css`);
await copyFile(`${ORT_DIST}ort-wasm-simd-threaded.asyncify.mjs`, `${OUT}ort/ort-wasm-simd-threaded.asyncify.js`);
await copyFile(`${ORT_DIST}ort-wasm-simd-threaded.asyncify.wasm`, `${OUT}ort/ort-wasm-simd-threaded.asyncify.wasm`);
const page = (await readFile(at("../../index.html"), "utf8"))
  .replace('href="lab.css"', 'href="proto.css"')
  .replace('src="lab.js"', 'src="proto.js"')
  .replace(/<title>[^<]*<\/title>/, "<title>PROTOTYPE: map legibility</title>");
await writeFile(`${OUT}index.html`, page);

const ctx = await esbuild.context({
  entryPoints: [
    { in: at("./main.ts"), out: "proto" },
    { in: at("./proto.css"), out: "proto" },
  ],
  outdir: OUT,
  bundle: true,
  format: "esm",
  target: "es2022",
  sourcemap: true,
  loader: { ".woff2": "file" },
  assetNames: "fonts/[name]",
  logLevel: "info",
  define: { __LAB_VERSION__: JSON.stringify("prototype") },
  plugins: [
    {
      name: "onnx-runtime",
      setup(build) {
        build.onResolve({ filter: /^onnxruntime-(web\/webgpu|common)$/ }, () => ({ path: `${ORT_DIST}ort.webgpu.min.mjs` }));
      },
    },
  ],
});
await ctx.watch();
const { port } = await ctx.serve({ servedir: OUT, port: PORT, host: "127.0.0.1" });
console.log(`Map-legibility prototype: http://localhost:${port}/  (?labels=0|A|B|C, ?pick=0|A|B|C, ?sample=N)`);
