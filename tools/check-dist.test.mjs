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
  await mkdir(join(dir, "fonts"));
  await mkdir(join(dir, "img"));
  await writeFile(join(dir, "shell.css"), "body { margin: 0; }\n");
  await writeFile(join(dir, "fonts", "x.woff2"), "");
  await writeFile(join(dir, "fonts", "LICENSE.txt"), "SIL Open Font License");
  await writeFile(join(dir, "img", "a.png"), "");
  await writeFile(join(dir, "img", "b.png"), "");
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

test("a colour in lab.css that doesn't come from a --lab-* property fails", async () => {
  const themed = `.lab { --lab-ink: #111418; --lab-rule: rgb(220 220 215); color: var(--lab-ink); border: 1px solid var(--lab-rule); }\n`;
  await writeFile(join(dir, "lab.css"), CLEAN_CSS + themed);
  expect(await checkDist(dir)).toEqual([]);
  await writeFile(
    join(dir, "lab.css"),
    `${CLEAN_CSS}${themed}.a:hover{color:#2f7d3b}.b{background:white;border-color:hsl(0 0% 50%)}@media (min-width:9px){.c{fill:var(--accent)}}.d{color:var(--lab-missing)}\n`,
  );
  expect(await checkDist(dir)).toEqual([
    "lab.css: colour not from a --lab-* property in color:#2f7d3b",
    "lab.css: colour not from a --lab-* property in background:white",
    "lab.css: colour not from a --lab-* property in border-color:hsl(0 0% 50%)",
    "lab.css: the host's custom property --accent in fill:var(--accent)",
    "lab.css: --lab-missing is used but never set",
  ]);
});

test("a URL in the HTML or CSS that names no file in the build fails", async () => {
  await writeFile(join(dir, "index.html"), CLEAN_HTML.replace('src="img/a.png"', 'src="img/gone.png?v=1"'));
  await writeFile(join(dir, "lab.css"), CLEAN_CSS.replace("fonts/x.woff2", "./fonts/y.woff2#face"));
  expect(await checkDist(dir)).toEqual(["index.html: no such file in the build: img/gone.png?v=1", "lab.css: no such file in the build: ./fonts/y.woff2#face"]);
});

test("a font with no licence beside it fails", async () => {
  await rm(join(dir, "fonts", "LICENSE.txt"));
  expect(await checkDist(dir)).toEqual(["fonts/x.woff2: no LICENSE.txt beside the font"]);
});

test("the colour rule reads nested rules and leaves font names alone", async () => {
  const themed = `.lab { --lab-ink: #111418; font-family: Tan, sans-serif; }\n`;
  await writeFile(join(dir, "lab.css"), CLEAN_CSS + themed);
  expect(await checkDist(dir)).toEqual([]);
  await writeFile(join(dir, "lab.css"), `${CLEAN_CSS}${themed}.b{color:#f00;&:hover{color:var(--lab-ink)}}\n`);
  expect(await checkDist(dir)).toEqual(["lab.css: colour not from a --lab-* property in color:#f00"]);
});

test("an empty or percent-encoded URL is no missing file, and any font needs its licence", async () => {
  await writeFile(join(dir, "img", "a b.png"), "");
  await writeFile(join(dir, "index.html"), CLEAN_HTML.replace('src="img/a.png"', 'src="img/a%20b.png"').replace('href="#lab"', 'href=""'));
  expect(await checkDist(dir)).toEqual([]);
  await mkdir(join(dir, "more"));
  await writeFile(join(dir, "more", "y.ttf"), "");
  expect(await checkDist(dir)).toEqual(["more/y.ttf: no LICENSE.txt beside the font"]);
});
