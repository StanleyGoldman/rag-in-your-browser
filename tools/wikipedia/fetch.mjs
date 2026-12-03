// Fetches each topic in content/wikipedia/topics.json from English Wikipedia
// as Markdown, pinned to the revision current when it runs:
//
//   node tools/wikipedia/fetch.mjs            every topic
//   node tools/wikipedia/fetch.mjs wordle     one topic by slug
//
// Writes content/wikipedia/<slug>/article.md (gitignored: the source the
// summaries are written from) and records the revision id and its time in
// content/wikipedia/<slug>/source.json, which the credit line cites. Prints
// each article's sections with their word counts, to choose from.
//
// The text comes from the TextExtracts API as plain text, so tables,
// infoboxes and references are dropped; "== Heading ==" lines become
// Markdown headings.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../content/wikipedia");
const API = "https://en.wikipedia.org/w/api.php";
const UA = "rag-in-your-browser-samples/0.1 (https://github.com/StanleyGoldman/rag-in-your-browser)";

const topics = JSON.parse(await readFile(join(ROOT, "topics.json"), "utf8"));
const only = process.argv[2];

for (const t of topics.filter((t) => !only || t.slug === only)) {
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
