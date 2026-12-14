# Wikipedia sample gists

The Lab's samples: 12 public gists under [StanleyGoldman](https://gist.github.com/StanleyGoldman), one per Wikipedia topic. Each holds 6–7 Markdown files, each summarizing one section of the article, and `CREDITS.yml`, the credit for them all. The Lab lists them in its sample menu (`SAMPLE_GISTS` in `src/logic.ts`), pinned by gist id and revision.

Most topics are from 2025–2026, after the default generator (Qwen3 0.6B) was trained, so the answer without retrieval (stage 6) misses and the answer with it (stage 5) lands. Cleopatra and Wordle are the controls, which the bare model mostly knows already.

## Files

- `topics.json`: the topics in menu order (the first is the menu's default). For each, its slug, its Wikipedia title, its sample questions and its sections: the file name in the gist, the section title and the article headings it covers (`Lead` is the text before the first heading).
- `<slug>/source.json`: the article revision the summaries were written from, with its link and time. `CREDITS.yml` cites it.
- `<slug>/gist/*.md`: the summaries, exactly as published, and `<slug>/gist/CREDITS.yml`, which `publish.mjs` writes.
- `<slug>/gist.json`: the published gist's id, URL, revision and title.
- `<slug>/questions.md`: candidate sample questions with their answers and files. The chosen ones go in the gist description.
- `<slug>/article.md` and `<slug>/source/` are gitignored: the fetched article and the text cut from it for each summary. `fetch.mjs --pinned` fetches them again at the revision in `source.json`.

## Shape of a summary

- First line `# <Topic> — <Section>`, then paragraphs and nothing else.
- Paragraphs of mixed length, so each chunk setting changes something. At the defaults (size 120, overlap 30) a paragraph of up to 120 words is one chunk and one of 121–210 is two that share 30 words:
  - one paragraph under 60 words and one of 60–119;
  - one of 130–210, when the section's source text holds 300 words or more;
  - none over 300.
- At most 550 words, not counting the first line, and at least 350 or 90% of the source text's words, whichever is fewer (some sections are short).
- Every paragraph names its subject, because a chunk is read on its own.
- No `|` anywhere in the text.
- Facts only from the cut source text.
- No credit line. Every file once ended `Adapted from the Wikipedia article …, CC BY-SA 4.0.`: cut by paragraph that line was a chunk of its own, the same in every file, and cut by heading it joined the last section. The credit is now in the gist's `CREDITS.yml` (the article, its revision and link, the licence, who adapted it), which the Lab doesn't read, since it reads only `.txt` and `.md` files.

## Gist description

`<Topic> — N sections summarized from Wikipedia (revision R), CC BY-SA 4.0. Try: <q1> | <q2> | <q3>`

The Lab splits the text after " Try: " on every `|` into questions, so a question can't contain `|`. It doesn't show a sample's text before " Try: ": for a sample it writes its own lead line, `Using the sample "<Topic>": N files summarized from Wikipedia, CC BY-SA 4.0.` A gist loaded by its link shows that text as it is. The questions are the `questions` in `topics.json`, chosen from the candidates in `questions.md`: each has a short answer found in exactly one file, and for the 2026 topics one the bare model can't know.

## Rebuilding

```sh
node tools/wikipedia/fetch.mjs     # article.md and source.json, at the current revision
node tools/wikipedia/fetch.mjs --pinned   # article.md again, at the revision in source.json
node tools/wikipedia/extract.mjs   # source/<file>, the text each summary is written from
node tools/wikipedia/check.mjs     # each summary's shape
node tools/wikipedia/publish.mjs   # create or update each gist, through gh
```

Each script takes a slug to work on one topic (`node tools/wikipedia/fetch.mjs wordle`); without one it works on them all. `fetch.mjs` needs the network, to reach en.wikipedia.org. `publish.mjs` needs the `gh` CLI logged in with the `gist` scope, and publishes under that account. None of them is a `make` target.

Fetching again moves to a newer revision; the summaries then need writing again from the new source. To write them again from the same facts, fetch with `--pinned`: the TextExtracts API that `fetch.mjs` uses serves only the newest revision, so `--pinned` reads the parse API's HTML for the recorded revision instead (a little different in shape, the same sections). `publish.mjs` updates a gist in place when `<slug>/gist.json` exists, so its id stays the same; the new revision it records then needs bumping in `SAMPLE_GISTS`. `tools/wikipedia/samples.test.mjs` (in `make check`) fails until it is: it checks `SAMPLE_GISTS` against every `gist.json`, in `topics.json`'s order.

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

The summaries were first written by Claude Fable 5.2, one subagent per topic, from the cut source text, on 2026-12-03, in paragraphs under 120 words each. They were written again the same way on 2026-12-14, from the same revisions, in the mixed lengths above.
