// PROTOTYPE, throwaway. Serves prototype/ on http://localhost:8001/, building
// each prototype's main.ts and page.css into its build/ folder (in memory
// while serving). Separate from build.mjs so the Lab's build and its checks
// never see the prototypes or Phaser.
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const ctx = await esbuild.context({
  entryPoints: [
    { in: at("./map/main.ts"), out: "main" },
    { in: at("./map/page.css"), out: "page" },
  ],
  outdir: at("./map/build/"),
  bundle: true,
  format: "esm",
  target: "es2022",
  sourcemap: true,
  loader: { ".woff2": "file" },
  assetNames: "[name]",
  logLevel: "info",
});
await ctx.watch();
const { port } = await ctx.serve({ servedir: at("."), port: 8001 });
console.log(`Map prototype: http://localhost:${port}/map/`);
