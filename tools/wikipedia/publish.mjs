// Publishes each topic's summaries as a public GitHub gist, through the
// logged-in `gh` CLI:
//
//   node tools/wikipedia/publish.mjs            every topic
//   node tools/wikipedia/publish.mjs wordle     one topic by slug
//
// A topic with no content/wikipedia/<slug>/gist.json gets a new gist; one
// with it has that gist updated in place, so its id and URL stay the same.
// Either way gist.json then holds the gist's id, URL, newest revision and
// title. The Lab pins the id, revision and title in SAMPLE_GISTS
// (src/logic.ts), which is edited by hand; tools/wikipedia/samples.test.mjs
// fails until the two agree.
//
// The description is the lead line and the sample questions the Lab reads:
// "<Title> — N sections summarized from Wikipedia (revision R), CC BY-SA 4.0. Try: q1 | q2 | q3"
// Each gist also gets CREDITS.yml, the credit for its summaries: the
// article, its revision and link, the licence, and who adapted it. The Lab
// reads only .txt and .md files, so the credit is never chunked. The same
// file is written to gist/CREDITS.yml, so gist/ holds what was published.
// Run check.mjs first: this publishes whatever is in gist/. It needs `gh`
// logged in with the gist scope, and the gist belongs to that account.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../content/wikipedia");
const topics = JSON.parse(await readFile(join(ROOT, "topics.json"), "utf8"));
const only = process.argv[2];

// Who wrote the summaries, and when: change it when they are written again.
const ADAPTED_BY = "Claude Fable 5.2, one summary per section from the section's text, 2026-12-14";

/** The gist's credit file, in YAML. */
function credits(t, source) {
  const q = (s) => JSON.stringify(s); // a JSON string is a YAML string
  return [
    "# The Markdown files in this gist summarize sections of a Wikipedia article.",
    "# They are adaptations, so they carry the article's licence.",
    `article: ${q(source.title)}`,
    `url: ${q(source.url)}`,
    `revision: ${source.revision}`,
    `revision_time: ${q(source.timestamp)}`,
    `license: ${q(source.license)}`,
    `license_url: "https://creativecommons.org/licenses/by-sa/4.0/"`,
    `adapted_by: ${q(ADAPTED_BY)}`,
    "files:",
    ...t.sections.flatMap((s) => [`  - file: ${q(s.file)}`, `    headings: [${s.headings.map(q).join(", ")}]`]),
  ].join("\n") + "\n";
}

for (const t of topics.filter((t) => !only || t.slug === only)) {
  const source = JSON.parse(await readFile(join(ROOT, t.slug, "source.json"), "utf8"));
  if (t.questions.some((q) => q.includes("|"))) throw new Error(`${t.slug}: a question holds "|"`);
  const description =
    `${t.title} — ${t.sections.length} sections summarized from Wikipedia (revision ${source.revision}), CC BY-SA 4.0.` +
    ` Try: ${t.questions.join(" | ")}`;
  const files = {};
  for (const s of t.sections) files[s.file] = { content: await readFile(join(ROOT, t.slug, "gist", s.file), "utf8") };
  files["CREDITS.yml"] = { content: credits(t, source) };
  await writeFile(join(ROOT, t.slug, "gist", "CREDITS.yml"), files["CREDITS.yml"].content);

  const recordPath = join(ROOT, t.slug, "gist.json");
  const record = existsSync(recordPath) ? JSON.parse(await readFile(recordPath, "utf8")) : null;
  const args = record
    ? ["api", "-X", "PATCH", `/gists/${record.id}`, "--input", "-"]
    : ["api", "-X", "POST", "/gists", "--input", "-"];
  const body = JSON.stringify(record ? { description, files } : { description, public: true, files });
  const gist = JSON.parse(execFileSync("gh", args, { input: body, encoding: "utf8" }));

  const out = { id: gist.id, url: gist.html_url, revision: gist.history[0].version, title: t.title };
  await writeFile(recordPath, JSON.stringify(out, null, 2) + "\n");
  console.log(`${t.slug}: ${out.url} @ ${out.revision}`);
}
