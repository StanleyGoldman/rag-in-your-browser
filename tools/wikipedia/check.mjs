// Checks the summaries in content/wikipedia/<slug>/gist/ against the shape
// the Lab's chunking wants (see content/wikipedia/README.md):
//
//   node tools/wikipedia/check.mjs            every topic with a gist/ folder
//   node tools/wikipedia/check.mjs wordle     one topic by slug
//
// Each file in topics.json must exist and have the "# <Topic> — <Section>"
// title, then paragraphs of mixed length, so each of the Lab's chunk
// settings changes something (at the defaults, size 120 and overlap 30, a
// paragraph of 121–210 words is two chunks sharing 30 words):
//   - one paragraph under 60 words and one of 60–119;
//   - one of 130–210, when the section's source text (source/<file>) holds
//     300 words or more;
//   - none over 300;
//   - at most 550 words in all (the title not counted), and at least 350 or
//     90% of the source text's words, whichever is fewer;
//   - no "|" anywhere, and no credit line: the credit is in CREDITS.yml.
// Prints each file's word count and paragraph lengths and every problem;
// exits 1 if there was any. Without source/ (it is gitignored) the source
// rules are skipped with a note.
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
  console.log(t.slug);
  for (const s of t.sections) {
    const path = join(ROOT, t.slug, "gist", s.file);
    if (!existsSync(path)) { fail(s.file, "missing"); continue; }
    const blocks = (await readFile(path, "utf8")).trim().split(/\n\s*\n/);
    if (blocks[0] !== `# ${t.title} — ${s.title}`) fail(s.file, `title is "${blocks[0]}"`);
    const body = blocks.slice(1);
    const lengths = body.map(words);
    if (body.some((p) => /^Adapted from the Wikipedia article/.test(p))) fail(s.file, "holds a credit line (it belongs in CREDITS.yml)");
    if (body.some((p) => /\|/.test(p))) fail(s.file, "holds a |");
    if (!lengths.some((n) => n < 60)) fail(s.file, "no paragraph under 60 words");
    if (!lengths.some((n) => n >= 60 && n < 120)) fail(s.file, "no paragraph of 60–119 words");
    lengths.forEach((n, i) => { if (n > 300) fail(s.file, `paragraph ${i + 1} has ${n} words`); });
    const total = lengths.reduce((a, b) => a + b, 0);
    if (total > 550) fail(s.file, `${total} words, over 550`);
    const sourcePath = join(ROOT, t.slug, "source", s.file);
    if (existsSync(sourcePath)) {
      const have = words(await readFile(sourcePath, "utf8"));
      const least = Math.min(350, Math.floor(have * 0.9));
      if (total < least) fail(s.file, `${total} words, under ${least} (source ${have})`);
      if (have >= 300 && !lengths.some((n) => n >= 130 && n <= 210)) fail(s.file, "no paragraph of 130–210 words");
    } else console.log(`  (no source/${s.file}: source rules skipped)`);
    console.log(`  ${s.file}: ${total} words in paragraphs of ${lengths.join(", ")}`);
  }
}
process.exit(problems ? 1 : 0);
