// The output check `make check` runs on dist/ after the build:
// `node tools/check-dist.mjs dist`. A host serves the Lab under any path and
// under a CSP with no inline styles, so the HTML and CSS must hold:
//
//   - no root-relative or off-origin `src`, `href` or `url()`: only relative
//     URLs, fragments and data: URLs;
//   - every relative URL names a file in the build;
//   - no inline <style> element and no style="…" attribute;
//   - dist/ holds no .mjs file, since nginx has no type for .mjs and a
//     module served with the wrong type fails to import;
//   - every font (.woff2, .woff, .ttf, .otf) has the fonts' LICENSE.txt beside it (the OFL asks
//     for the licence to ship with the fonts);
//   - and in lab.css, every colour comes from a --lab-* custom property set
//     in lab.css, and no other custom property is read: a host re-themes the
//     Lab through those, and the Lab needs none of the host's.
//
// JavaScript text isn't scanned: the bundled runtime names many hosts it
// never fetches. Its same-origin settings are tested through mount()
// (src/lab.test.ts) instead.

import { readdir, readFile } from "node:fs/promises";
import { join, posix, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

// Not after a word character or "-": data-src= is no URL.
const HTML_URL = /(?<![\w-])(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']*))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/gi;
const STYLE_ELEMENT = /<style[\s>]/i;
const STYLE_ATTRIBUTE = /\sstyle\s*=/i;

// The CSS named colours (CSS Color 4), which esbuild's minifier also writes for
// a hex value when the name is shorter (#f00 → red).
const COLOUR_NAMES =
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen";
// A hex colour, a colour function or a named colour, not inside a longer name.
const COLOUR = new RegExp(
  String.raw`#[0-9a-f]{3,8}(?![\w-])|(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(?:${COLOUR_NAMES.replaceAll(" ", "|")})(?![\w-])`,
  "i",
);
const FONT = /\.(?:woff2?|ttf|otf)$/i;
const VAR_USE = /var\(\s*(--[\w-]+)/g;

/**
 * The Lab's theme rule for lab.css: every colour comes from a --lab-* custom
 * property set in lab.css itself, so a host re-themes the Lab by setting those
 * and the Lab reads none of the host's own properties.
 */
function themeProblems(path, css) {
  const problems = [];
  const declared = new Set();
  const read = [];
  let text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  // Blocks are read innermost first, each then cut out with its selector, so
  // the declarations around a nested rule (or inside @media) are read too.
  const blocks = [];
  const innermost = /[^{};]*\{([^{}]*)\}/g;
  while (innermost.test(text)) {
    innermost.lastIndex = 0;
    text = text.replace(innermost, (_, block) => (blocks.push(block), ""));
  }
  for (const block of blocks) {
    for (const raw of block.split(";")) {
      const decl = raw.trim();
      const colon = decl.indexOf(":");
      if (colon < 0) continue;
      const property = decl.slice(0, colon).trim();
      // Strings and url()s hold no colours: font names, file names.
      const value = decl.slice(colon + 1).replace(/"[^"]*"|'[^']*'|url\([^)]*\)/g, "");
      if (property.startsWith("--")) declared.add(property);
      for (const [, name] of value.matchAll(VAR_USE)) {
        if (name.startsWith("--lab-")) read.push(name);
        else problems.push(`${path}: the host's custom property ${name} in ${decl}`);
      }
      // A font name is no colour, though esbuild leaves it unquoted (font-family:Tan).
      const fontName = property === "font-family" || property === "font";
      if (!property.startsWith("--lab-") && !fontName && COLOUR.test(value)) problems.push(`${path}: colour not from a --lab-* property in ${decl}`);
    }
  }
  for (const name of new Set(read)) if (!declared.has(name)) problems.push(`${path}: ${name} is used but never set`);
  return problems;
}

/** Whether a URL leaves the build's own folder: root-relative, protocol-relative or with a scheme other than data:. */
function offOrigin(url) {
  const u = url.trim();
  if (u.startsWith("/")) return true;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(u);
  return scheme !== null && scheme[1].toLowerCase() !== "data";
}

/** The build file a relative URL in `from` names, or `from` itself for an empty URL, a fragment or a data: URL. */
function target(from, url) {
  const u = url.trim();
  if (u === "" || u.startsWith("#") || /^data:/i.test(u)) return from;
  const path = u.replace(/[?#].*$/, "");
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // A stray % stays as written: the file check then names the URL.
  }
  return posix.join(posix.dirname(from), decoded);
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
  const all = await files(dir);
  const present = new Set(all);
  for (const path of all) {
    if (FONT.test(path) && !present.has(posix.join(posix.dirname(path), "LICENSE.txt"))) {
      problems.push(`${path}: no LICENSE.txt beside the font`);
    }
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
      else if (!present.has(target(path, url))) problems.push(`${path}: no such file in the build: ${url}`);
    }
    if (path === "lab.css") problems.push(...themeProblems(path, text));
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
