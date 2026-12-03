// The output check (tools/check-dist.mjs) on a small stand-in for dist/:
// clean, it finds nothing; each planted fault, it names.
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { checkDist } from "./check-dist.mjs";

let dir = "";

const CLEAN_HTML = `<!doctype html>
<html><head><link rel="stylesheet" href="lab.css"><link rel="stylesheet" href="./shell.css"></head>
<body><a href="#lab">skip</a><div id="lab" data-src="/not-a-url"></div><img src="img/a.png" alt=""><script type="module" src="lab.js"></script></body></html>
`;
const CLEAN_CSS = `@font-face { font-family: x; src: url("fonts/x.woff2") format("woff2"); }
.a { background: url(img/b.png); }
`;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "check-dist-"));
  await mkdir(join(dir, "ort"));
  await writeFile(join(dir, "index.html"), CLEAN_HTML);
  await writeFile(join(dir, "lab.css"), CLEAN_CSS);
  // JavaScript isn't scanned: the bundled runtime names hosts it never fetches.
  await writeFile(join(dir, "lab.js"), `fetch("https://cdn.jsdelivr.net/x"); const s = 'style="a"';`);
  await writeFile(join(dir, "ort", "factory.js"), "export {};");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("a clean build has no problems", async () => {
  expect(await checkDist(dir)).toEqual([]);
});

test("a style attribute or an inline <style> in the HTML fails", async () => {
  await writeFile(join(dir, "index.html"), CLEAN_HTML.replace('<div id="lab"', '<div id="lab" style="color: red"'));
  expect(await checkDist(dir)).toEqual(['index.html: inline style attribute (style="…")']);
  await writeFile(join(dir, "index.html"), CLEAN_HTML.replace("</head>", "<style>.a{}</style></head>"));
  expect(await checkDist(dir)).toEqual(["index.html: inline <style> element"]);
});

test("a root-relative or off-origin URL in the HTML or CSS fails", async () => {
  await writeFile(join(dir, "index.html"), CLEAN_HTML.replace('src="lab.js"', 'src="/lab.js"'));
  await writeFile(join(dir, "lab.css"), `${CLEAN_CSS}.b { background: url('https://example.com/c.png'); }\n.c { background: url(//example.com/d.png); }\n`);
  expect(await checkDist(dir)).toEqual([
    "index.html: root-relative or off-origin URL /lab.js",
    "lab.css: root-relative or off-origin URL https://example.com/c.png",
    "lab.css: root-relative or off-origin URL //example.com/d.png",
  ]);
});

test("any .mjs file fails, wherever it is", async () => {
  await writeFile(join(dir, "ort", "factory.mjs"), "export {};");
  expect(await checkDist(dir)).toEqual(["ort/factory.mjs: .mjs file (nginx has no type for .mjs)"]);
});
