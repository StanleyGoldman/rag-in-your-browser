// Checks the summaries in content/wikipedia/<slug>/gist/ against the shape
// the Lab's chunking wants (see content/wikipedia/README.md):
//
//   node tools/wikipedia/check.mjs            every topic with a gist/ folder
//   node tools/wikipedia/check.mjs wordle     one topic by slug
//
// Each file in topics.json must exist and have the "# <Topic> — <Section>"
// title, paragraphs under 120 words (one chunk each) with no "|" in them,
// 120–350 words in all (the title and the credit line not counted), and the
// topic's credit line last. Prints each file's word count and every problem;
// exits 1 if there was any.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../content/wikipedia");
const topics = JSON.parse(await readFile(join(ROOT, "topics.json"), "utf8"));
const only = process.argv[2];
let problems = 0;
const fail = (where, what) => { problems++; console.log(`  ✗ ${where}: ${what}`); };
const words = (s) => s.split(/\s+/).filter(Boolean).length;

for (const t of topics.filter((t) => (only ? t.slug === only : existsSync(join(ROOT, t.slug, "gist"))))) {
  const source = JSON.parse(await readFile(join(ROOT, t.slug, "source.json"), "utf8"));
  const credit = `Adapted from the Wikipedia article [${source.title}](${source.url}) (revision ${source.revision}), CC BY-SA 4.0.`;
  console.log(t.slug);
  for (const s of t.sections) {
    const path = join(ROOT, t.slug, "gist", s.file);
    if (!existsSync(path)) { fail(s.file, "missing"); continue; }
    const blocks = (await readFile(path, "utf8")).trim().split(/\n\s*\n/);
    if (blocks[0] !== `# ${t.title} — ${s.title}`) fail(s.file, `title is "${blocks[0]}"`);
    if (blocks.at(-1) !== credit) fail(s.file, "last line isn't the credit line");
    const body = blocks.slice(1, -1);
    body.forEach((p, i) => { if (words(p) >= 120) fail(s.file, `paragraph ${i + 1} has ${words(p)} words`); });
    if (body.some((p) => /\|/.test(p))) fail(s.file, "holds a |");
    const total = body.reduce((n, p) => n + words(p), 0);
    if (total < 120 || total > 350) fail(s.file, `${total} words`);
    console.log(`  ${s.file}: ${total} words in ${body.length} paragraphs`);
  }
}
process.exit(problems ? 1 : 0);
