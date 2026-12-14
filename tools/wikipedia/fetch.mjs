// Fetches each topic in content/wikipedia/topics.json from English Wikipedia
// as Markdown, pinned to the revision current when it runs:
//
//   node tools/wikipedia/fetch.mjs            every topic
//   node tools/wikipedia/fetch.mjs wordle     one topic by slug
//   node tools/wikipedia/fetch.mjs --pinned   again at the revision in source.json
//
// Writes content/wikipedia/<slug>/article.md (gitignored: the source the
// summaries are written from) and records the revision id and its time in
// content/wikipedia/<slug>/source.json, which the credit line cites. Prints
// each article's sections with their word counts, to choose from.
//
// The text comes from the TextExtracts API as plain text, so tables,
// infoboxes and references are dropped; "== Heading ==" lines become
// Markdown headings.
//
// TextExtracts always serves the newest revision, whatever revision is asked
// for. So --pinned (for rewriting summaries without changing their facts)
// reads the revision recorded in source.json through the parse API instead,
// as HTML, and turns it into the same shape: headings, paragraphs and list
// items, with tables, figures, references and navigation boxes dropped. It
// leaves source.json as it is. The two shapes differ a little (for Grand
// Theft Auto VI, 8,864 words against 9,199), but hold the same sections.
import { Window } from "happy-dom";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../content/wikipedia");
const API = "https://en.wikipedia.org/w/api.php";
const UA = "rag-in-your-browser-samples/0.1 (https://github.com/StanleyGoldman/rag-in-your-browser)";

const topics = JSON.parse(await readFile(join(ROOT, "topics.json"), "utf8"));
const pinned = process.argv.includes("--pinned");
const only = process.argv.slice(2).find((a) => !a.startsWith("--"));

/** The article at `revision` as Markdown, from the parse API's HTML. */
async function pinnedMarkdown(revision) {
  const params = new URLSearchParams({
    action: "parse", format: "json", formatversion: "2", oldid: String(revision),
    prop: "text", disableeditsection: "1", disabletoc: "1",
  });
  const res = await fetch(`${API}?${params}`, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`revision ${revision}: HTTP ${res.status}`);
  const { parse } = await res.json();
  const doc = new Window().document;
  doc.body.innerHTML = parse.text;
  const root = doc.querySelector(".mw-parser-output");
  root.querySelectorAll(
    "table, figure, style, link, .reflist, .references, .navbox, .hatnote, .shortdescription, " +
    "sup.reference, .mw-empty-elt, .metadata, .thumb, .gallery, .noprint",
  ).forEach((e) => e.remove());
  const flat = (e) => e.textContent.replace(/\s+/g, " ").trim();
  const out = [`# ${parse.title}`];
  for (const el of root.children) {
    const h = el.matches("div.mw-heading") ? el.querySelector("h2, h3, h4, h5, h6") : el.matches("h2, h3, h4, h5, h6") ? el : null;
    if (h) out.push(`${"#".repeat(Number(h.tagName[1]))} ${flat(h)}`);
    else if (el.matches("p, blockquote, dl") && flat(el)) out.push(flat(el));
    else if (el.matches("ul, ol")) {
      // Each item's own text, without its nested list's items, which come as their own lines.
      const own = (li) => { const c = li.cloneNode(true); c.querySelectorAll("ul, ol").forEach((x) => x.remove()); return flat(c); };
      const items = [...el.querySelectorAll("li")].map(own).filter(Boolean);
      if (items.length) out.push(items.join("\n"));
    }
  }
  return out.join("\n\n") + "\n";
}

for (const t of topics.filter((t) => !only || t.slug === only)) {
  if (pinned) {
    const source = JSON.parse(await readFile(join(ROOT, t.slug, "source.json"), "utf8"));
    const md = await pinnedMarkdown(source.revision);
    await writeFile(join(ROOT, t.slug, "article.md"), md);
    console.log(`${t.slug}: revision ${source.revision}, ${md.split(/\s+/).length} words`);
    continue;
  }
  const params = new URLSearchParams({
    action: "query", format: "json", formatversion: "2", redirects: "1",
    prop: "extracts|revisions", explaintext: "1", exsectionformat: "wiki",
    rvprop: "ids|timestamp", titles: t.title,
  });
  const res = await fetch(`${API}?${params}`, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`${t.title}: HTTP ${res.status}`);
  const page = (await res.json()).query.pages[0];
  if (page.missing) throw new Error(`${t.title}: no such page`);
  const rev = page.revisions[0];

  const md = `# ${page.title}\n\n` + page.extract
    .replace(/^(={2,6}) *(.+?) *\1$/gm, (_, eq, h) => `${"#".repeat(eq.length)} ${h}`)
    .replace(/\n{3,}/g, "\n\n")
    .trim() + "\n";

  const dir = join(ROOT, t.slug);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "article.md"), md);
  const source = {
    title: page.title,
    url: `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(page.title.replace(/ /g, "_"))}&oldid=${rev.revid}`,
    revision: rev.revid,
    timestamp: rev.timestamp,
    license: "CC BY-SA 4.0",
  };
  await writeFile(join(dir, "source.json"), JSON.stringify(source, null, 2) + "\n");

  // Sections with their own word counts (text up to the next heading of any level).
  console.log(`\n## ${page.title} — revision ${rev.revid} (${rev.timestamp}), ${md.split(/\s+/).length} words`);
  const parts = md.split(/^(#{2,6} .+)$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const words = parts[i + 1].split(/\s+/).filter(Boolean).length;
    console.log(`${"  ".repeat(parts[i].indexOf(" ") - 2)}${parts[i].replace(/^#+ /, "")} (${words})`);
  }
}
