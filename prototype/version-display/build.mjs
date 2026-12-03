// PROTOTYPE, throw away. Serves the version-display prototype on
// http://localhost:8060/, rebuilding when its sources change. Separate from
// build.mjs so the Lab's build and `make check` never see it.
//
// prototype/version-display/build/ (gitignored) holds index.html (the Lab's
// page, loading proto.js and proto.css), shell.css and fonts/.
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { labVersion } from "../../release.mjs";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const OUT = at("./build/");
const PORT = Number(process.env.PORT ?? 8060);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await copyFile(at("../../src/shell.css"), `${OUT}shell.css`);
const page = (await readFile(at("../../index.html"), "utf8"))
  .replace('href="lab.css"', 'href="proto.css"')
  .replace('src="lab.js"', 'src="proto.js"')
  .replace(/<title>[^<]*<\/title>/, "<title>PROTOTYPE: version display</title>");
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
  // The real stamp (git describe), so the variants show a string as long as a between-releases build's.
  define: { __LAB_VERSION__: JSON.stringify(labVersion(at("../.."), process.env)) },
  // The fake runtime never loads a model, so Transformers.js stays out of the bundle.
  external: ["@huggingface/transformers"],
});
await ctx.watch();
const { port } = await ctx.serve({ servedir: OUT, port: PORT, host: "127.0.0.1" });
console.log(`Version-display prototype: http://localhost:${port}/  (?variant=A|B|C|D|E, ?v=1.2.3 to try another version string)`);
