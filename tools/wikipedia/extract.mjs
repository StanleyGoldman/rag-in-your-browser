// Cuts each topic's chosen sections out of its fetched article, so the
// summarizer reads exactly the text a summary is written from:
//
//   node tools/wikipedia/extract.mjs            every topic
//   node tools/wikipedia/extract.mjs wordle     one topic by slug
//
// For each section in content/wikipedia/topics.json, writes
// content/wikipedia/<slug>/source/<file> (gitignored, like article.md): the
// text under each of its headings, subsections included, up to the next
// heading at the same level or higher, or the next heading that is itself
// listed for the topic. "Lead" is the text before the first
// heading. A heading the article lacks, or holds twice, stops the run.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../content/wikipedia");
const topics = JSON.parse(await readFile(join(ROOT, "topics.json"), "utf8"));
const only = process.argv[2];

for (const t of topics.filter((t) => !only || t.slug === only)) {
  const lines = (await readFile(join(ROOT, t.slug, "article.md"), "utf8")).split("\n");
  const heading = (l) => /^(#{2,6}) (.+)$/.exec(l);
  // A subsection chosen in its own right is cut from under its parent, so no text is summarized twice.
  const listed = new Set(t.sections.flatMap((s) => s.headings));

  function cut(name) {
    if (name === "Lead") {
      const end = lines.findIndex((l, i) => i > 0 && heading(l));
      return lines.slice(1, end).join("\n").trim();
    }
    const hits = lines.flatMap((l, i) => (heading(l)?.[2] === name ? [i] : []));
    if (hits.length !== 1) throw new Error(`${t.slug}: heading "${name}" found ${hits.length} times`);
    const start = hits[0];
    const level = heading(lines[start])[1].length;
    let end = start + 1;
    const stop = (h) => h && (h[1].length <= level || listed.has(h[2]));
    while (end < lines.length && !stop(heading(lines[end]))) end++;
    return lines.slice(start, end).join("\n").trim();
  }

  await mkdir(join(ROOT, t.slug, "source"), { recursive: true });
  for (const s of t.sections) {
    const text = s.headings.map(cut).join("\n\n");
    await writeFile(join(ROOT, t.slug, "source", s.file), text + "\n");
    console.log(`${t.slug}/${s.file}: ${text.split(/\s+/).length} words`);
  }
}
