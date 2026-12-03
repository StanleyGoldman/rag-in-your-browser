// The output check `make check` runs on dist/ after the build:
// `node tools/check-dist.mjs dist`. A host serves the Lab under any path and
// under a CSP with no inline styles, so the HTML and CSS must hold:
//
//   - no root-relative or off-origin `src`, `href` or `url()`: only relative
//     URLs, fragments and data: URLs;
//   - no inline <style> element and no style="…" attribute;
//   - and dist/ holds no .mjs file, since nginx has no type for .mjs and a
//     module served with the wrong type fails to import.
//
// JavaScript text isn't scanned: the bundled runtime names many hosts it
// never fetches. Its same-origin settings are tested through mount()
// (src/lab.test.ts) instead.

import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

// Not after a word character or "-": data-src= is no URL.
const HTML_URL = /(?<![\w-])(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']*))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/gi;
const STYLE_ELEMENT = /<style[\s>]/i;
const STYLE_ATTRIBUTE = /\sstyle\s*=/i;

/** Whether a URL leaves the build's own folder: root-relative, protocol-relative or with a scheme other than data:. */
function offOrigin(url) {
  const u = url.trim();
  if (u.startsWith("/")) return true;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(u);
  return scheme !== null && scheme[1].toLowerCase() !== "data";
}

function urls(text, pattern) {
  return [...text.matchAll(pattern)].map((m) => m.slice(1).find((g) => g !== undefined) ?? "");
}

/** Every file under `dir`, by its path inside it with / separators, sorted. */
async function files(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join("/"))
    .sort();
}

/** The problems in a build folder, one line each: empty when it's clean. */
export async function checkDist(dir) {
  const problems = [];
  for (const path of await files(dir)) {
    if (path.endsWith(".mjs")) {
      problems.push(`${path}: .mjs file (nginx has no type for .mjs)`);
      continue;
    }
    const isHtml = path.endsWith(".html");
    if (!isHtml && !path.endsWith(".css")) continue;
    const text = await readFile(join(dir, path), "utf8");
    if (isHtml) {
      if (STYLE_ELEMENT.test(text)) problems.push(`${path}: inline <style> element`);
      if (STYLE_ATTRIBUTE.test(text)) problems.push(`${path}: inline style attribute (style="…")`);
    }
    for (const url of urls(text, isHtml ? HTML_URL : CSS_URL)) {
      if (offOrigin(url)) problems.push(`${path}: root-relative or off-origin URL ${url}`);
    }
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = (process.argv[2] ?? "dist").replace(/\/+$/, "");
  const problems = await checkDist(dir);
  for (const p of problems) console.error(`check-dist: ${p}`);
  if (problems.length > 0) process.exit(1);
  console.log(`check-dist: ${dir}/ is clean`);
}
