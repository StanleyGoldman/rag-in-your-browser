# Wikipedia sample gists

The Lab's samples: 12 public gists under [StanleyGoldman](https://gist.github.com/StanleyGoldman), one per Wikipedia topic. Each holds 6–7 Markdown files, and each file summarizes one section of the article. The Lab lists them in its sample menu (`SAMPLE_GISTS` in `src/logic.ts`), pinned by gist id and revision.

Most topics are from 2025–2026, after the default generator (Qwen3 0.6B) was trained, so the answer without retrieval (stage 6) misses and the answer with it (stage 5) lands. Cleopatra and Wordle are the controls, which the bare model mostly knows already.

## Files

- `topics.json`: the topics in menu order (the first is the menu's default). For each, its slug, its Wikipedia title, its sample questions and its sections: the file name in the gist, the section title and the article headings it covers (`Lead` is the text before the first heading).
- `<slug>/source.json`: the article revision the summaries were written from, with its link and time. The credit line cites it.
- `<slug>/gist/*.md`: the summaries, exactly as published.
- `<slug>/gist.json`: the published gist's id, URL, revision and title.
- `<slug>/questions.md`: candidate sample questions with their answers and files. The chosen ones go in the gist description.
- `<slug>/article.md` and `<slug>/source/` are gitignored: the fetched article and the text cut from it for each summary.

## Shape of a summary

- First line `# <Topic> — <Section>`.
- 120–350 words, not counting the first and last lines, in paragraphs under 120 words, so each paragraph is one chunk at the default chunk size. Every paragraph names its subject, because a chunk is read on its own.
- No `|` anywhere in the text.
- Facts only from the cut source text.
- Last line: `Adapted from the Wikipedia article [<Title>](<url with oldid>) (revision <id>), CC BY-SA 4.0.` The summaries are adaptations, so they carry the article's licence.

## Gist description

`<Topic> — N sections summarized from Wikipedia (revision R), CC BY-SA 4.0. Try: <q1> | <q2> | <q3>`

The Lab splits the text after " Try: " on every `|` into questions, so a question can't contain `|`. It doesn't show a sample's text before " Try: ": for a sample it writes its own lead line, `Using the sample "<Topic>": N files summarized from Wikipedia, CC BY-SA 4.0.` A gist loaded by its link shows that text as it is. The questions are the `questions` in `topics.json`, chosen from the candidates in `questions.md`: each has a short answer found in exactly one file, and for the 2026 topics one the bare model can't know.

## Rebuilding

```sh
node tools/wikipedia/fetch.mjs     # article.md and source.json, at the current revision
node tools/wikipedia/extract.mjs   # source/<file>, the text each summary is written from
node tools/wikipedia/check.mjs     # each summary's shape and credit line
node tools/wikipedia/publish.mjs   # create or update each gist, through gh
```

Each script takes a slug to work on one topic (`node tools/wikipedia/fetch.mjs wordle`); without one it works on them all. `fetch.mjs` needs the network, to reach en.wikipedia.org. `publish.mjs` needs the `gh` CLI logged in with the `gist` scope, and publishes under that account. None of them is a `make` target.

Fetching again moves to a newer revision; the summaries then need writing again from the new source. `publish.mjs` updates a gist in place when `<slug>/gist.json` exists, so its id stays the same; the new revision it records then needs bumping in `SAMPLE_GISTS`. `tools/wikipedia/samples.test.mjs` (in `make check`) fails until it is: it checks `SAMPLE_GISTS` against every `gist.json`, in `topics.json`'s order.

## Adding a topic

1. Add the topic to `topics.json` at its place in the menu: a `slug`, the article's `title` as Wikipedia has it, and empty `sections` and `questions`. From here until step 9, `make check` fails: `samples.test.mjs` finds no `gist.json` for the topic, and then no pin for it.
2. Run `node tools/wikipedia/fetch.mjs <slug>`. It writes `article.md` and `source.json` and prints the article's headings with their word counts.
3. Choose 6 or 7 sections from that list and write them in `topics.json`: each one's `file`, its `title` and the `headings` it covers.
4. Run `node tools/wikipedia/extract.mjs <slug>`. It writes `source/<file>` for each section, and stops on a heading the article lacks or holds twice.
5. Write each summary in `<slug>/gist/<file>` from `source/<file>` alone, in the shape above.
6. Run `node tools/wikipedia/check.mjs <slug>` until it finds no problem.
7. Write `<slug>/questions.md` and put the chosen questions (3 for every topic so far) in the topic's `questions` in `topics.json`.
8. Run `node tools/wikipedia/publish.mjs <slug>`. It creates a public gist and writes `gist.json`. Give the slug: without it, every topic is published again.
9. Add the gist's `id`, `revision` and `title` from `gist.json` to `SAMPLE_GISTS` in `src/logic.ts`, at the same place as in `topics.json`.
10. Run `make check`, then load the sample in the Lab (`make serve`) and ask its questions.

The summaries were written by Claude Fable 5.2, one subagent per topic, from the cut source text, on 2026-12-03.
