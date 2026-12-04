// PROTOTYPE, throw away. Builds the Lab, bundles the About card variants beside
// it and serves dist/ on http://localhost:8030/about.html (`make prototype`).
import { execFileSync } from "node:child_process";
import { readFile, writeFile, copyFile } from "node:fs/promises";
import * as esbuild from "esbuild";

const at = (p) => new URL(p, import.meta.url).pathname;
execFileSync("node", [at("../../build.mjs")], { stdio: "inherit", cwd: at("../..") });
const define = { __LAB_VERSION__: JSON.stringify(process.env.LAB_VERSION ?? "1.0.0") };
await esbuild.build({ entryPoints: [at("./main.ts")], outfile: at("../../dist/about.js"), bundle: true, format: "esm", define, loader: { ".woff2": "file" } });
await copyFile(at("./about.css"), at("../../dist/about.css"));
const html = (await readFile(at("../../index.html"), "utf8"))
  .replace('src="lab.js"></script>', 'src="lab.js"></script>\n<script type="module" src="about.js"></script>')
  .replace('href="lab.css">', 'href="lab.css">\n<link rel="stylesheet" href="about.css">');
await writeFile(at("../../dist/about.html"), html);
const { port } = await (await esbuild.context({})).serve({ servedir: at("../../dist"), port: 8030 });
console.log(`About card variants: http://localhost:${port}/about.html?v=a`);
