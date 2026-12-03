# Wikipedia sample gists

The Lab's samples: 12 public gists under [StanleyGoldman](https://gist.github.com/StanleyGoldman), one per Wikipedia topic. Each holds 6–7 Markdown files, and each file summarizes one section of the article. The Lab lists them in its sample menu (`SAMPLE_GISTS` in `src/logic.ts`), pinned by gist id and revision.

Most topics are from 2025–2026, after the default generator (Qwen3 0.6B) was trained, so the answer without retrieval (stage 6) misses and the answer with it (stage 5) lands. Cleopatra and Wordle are the controls, which the bare model mostly knows already.

## Files

- `topics.json`: the topics in menu order (the first is the menu's default). For each, its slug, its Wikipedia title and its sections: the file name in the gist, the section title and the article headings it covers (`Lead` is the text before the first heading).
- `<slug>/source.json`: the article revision the summaries were written from, which the credit line cites.
- `<slug>/gist/*.md`: the summaries, exactly as published.
- `<slug>/gist.json`: the published gist's id, URL and revision.
- `<slug>/questions.md`: candidate sample questions with their answers and files. The chosen ones go in the gist description.
- `<slug>/article.md` and `<slug>/source/` are gitignored: the fetched article and the text cut from it for each summary.

## Shape of a summary

- First line `# <Topic> — <Section>`.
- 150–350 words in paragraphs under 120 words, so each paragraph is one chunk. Every paragraph names its subject, because a chunk is read on its own.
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

Fetching again moves to a newer revision; the summaries then need writing again from the new source. `publish.mjs` updates a gist in place when `<slug>/gist.json` exists, so its id stays the same; the new revision it records then needs bumping in `SAMPLE_GISTS`. `tools/wikipedia/samples.test.mjs` (in `make check`) fails until it is: it checks `SAMPLE_GISTS` against every `gist.json`, in `topics.json`'s order.

The summaries were written by Claude Fable 5.2, one subagent per topic, from the cut source text, on 2026-12-03.
