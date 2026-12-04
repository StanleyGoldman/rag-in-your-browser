# Usage events

The Lab says what happens in it as usage events. It never calls an analytics product itself: a host page that wants the numbers listens for the events and forwards them where it likes. The blog forwards them to Umami as `lab-<name>`. A host that doesn't listen sends nothing anywhere.

## The contract

This page is the contract between the Lab and every host that reads its events. **Renaming or removing an event, or one of its fields, or changing what a field means, is a breaking change**: a host's dashboards and filters stop matching without an error. Adding a new event or a new field is not breaking.

Each event is a `CustomEvent` named `rag-in-your-browser:usage`, fired on `window`. Its `detail` holds the event's name and its data:

```js
window.addEventListener("rag-in-your-browser:usage", (e) => {
  const { name, data } = e.detail; // "ask", { chunks: 12, size: 120, overlap: 30, by: "paragraph", topK: 3, version: "1.1.0" }
});
```

Listen before the Lab's script runs. The `gpu` event fires as soon as the Lab mounts, so a listener added later misses it. Load your own script first; [`embedding.md`](embedding.md) shows the order.

## What the data holds

Every field is one of these:

- a count
- a timing in whole milliseconds
- a boolean
- a value from a fixed list, as given below

The data never holds anything the reader typed or picked: no question, no document or chunk text, and no file or folder names. `src/events.ts` types each event's fields so that nothing else fits, and `src/events.test.ts` checks a whole run with marker strings in a file name, a folder name, a pasted document and a question: no marker reaches an event.

Every event's data also has `version`, the Lab release that fired it: `1.0.0` from a build of the tag `v1.0.0`, `1.0.0-3-g<commit>` from a build three commits after it, and `dev` in the tests. With it, numbers from before and after a release can be told apart.

## The events

| name | fires when | data |
| --- | --- | --- |
| `gpu` | the WebGPU check ends | `ready`, `f16` |
| `model-load` | a model finishes loading | `model`, `choice`, `source`, `ms` |
| `download-start` | the reader starts or resumes a model's download | `model`, `choice`, `mb` |
| `download-cancel` | the reader cancels a download | `model`, `choice`, `mb` |
| `download-done` | a download finishes | `model`, `choice`, `mb` |
| `model-remove` | the reader removes a stored model | `model`, `choice` |
| `document` | text is ready to chunk | `source`, `files`, `chunks` |
| `chunking` | the reader releases a chunking slider or picks another Cut at | `size`, `overlap`, `by` |
| `retrieval` | the reader releases the Chunks retrieved slider (new in 1.1.0) | `topK` |
| `ask` | the reader asks a question | `chunks`, `size`, `overlap`, `by`, `topK` |
| `answer` | one answer is written | `mode`, `firstTokenMs`, `tokPerSec` |
| `error` | a stage fails | `stage` |

## The fields

- `ready` (boolean): the Lab has a GPU device to run on. False when the browser has no WebGPU, gives no adapter, has no adapter with `shader-f16`, or the device fails to open.
- `f16` (boolean): the Lab found a real GPU (not a CPU fallback) with `shader-f16`. It is true with `ready` false only when that GPU's device failed to open.
- `model`: `generator` (the model that writes the answers) or `embedder` (the model that embeds the text). In 0.1.0, before the model menus, these were always Qwen3 0.6B and all-MiniLM-L6-v2; since 0.2.0 `choice` says which.
- `choice` (new in 0.2.0): which model, from a fixed list. A host that reads only `model` keeps working; to tell the models apart, read `choice` too. Events from 0.1.0 have no `choice`, and their model is the default.
  - generators: `qwen3-0.6b` (the default), `smollm2-360m`, `lfm2-1.2b`, `gemma3-1b`
  - embedders: `all-minilm-l6-v2` (the default), `bge-small-en-v1.5`, `arctic-embed-xs`, `multilingual-e5-small`, `all-mpnet-base-v2`, `nomic-embed-v1.5`
  - `other`: a model folder the reader picked that doesn't hold one of the listed models file for file. Its folder name and files never go in the event.

  Adding a model to the menus adds a value here.
- `source` on `model-load`:
  - `folder`: from folders the reader picked
  - `storage`: from the browser's storage, downloaded on an earlier visit
  - `download`: from a download made on this visit
- `ms` (number): how long the load took, from reading the files until the model is ready on the GPU.
- `mb` (number): how many megabytes (10⁶ bytes, rounded down) of the model the browser has so far. On `download-start` this is what an earlier, unfinished download left (0 for a fresh one). On `download-cancel` it is what had arrived when the reader cancelled; a resume may keep slightly less, since the part being written is dropped. On `download-done` it is the model's whole size.
- `source` on `document`:
  - `sample`: the reader used a sample from the Start from a sample menu, each a gist (before 1.0.0, a made-up text from a button: Use the sample in 0.1.0, One file and Several files in 0.2.0)
  - `file`: the reader added one or more files
  - `folder`: the reader added a folder (new in 0.2.0; a host that lists the sources should expect it)
  - `gist`: the reader added a GitHub gist's files (new in 1.0.0; a host that lists the sources should expect it)
  - `paste`: the reader pasted or typed text into a file. This fires once the reader stops typing for a second, not on each key, and not when no file has any text left.

  Removing or renaming a file fires nothing.
- `files` (number, new in 0.2.0): how many files the Lab holds after the change, counting empty ones.
- `chunks` (number): how many chunks the text makes with the current sliders.
- `size`, `overlap` (numbers): the chunking sliders' values, in words.
- `by` (new in 1.1.0): where the text is cut first, stage 3's Cut at. Events from before 1.1.0 have no `by`, and their text was cut at blank lines.
  - `paragraph`: at blank lines only (the default)
  - `heading`: at Markdown headings too, each chunk carrying its headings
- `topK` (number, new in 1.1.0): how many of the best-scored chunks go into the prompt, stage 4's Chunks retrieved, from 1 to 8. Events from before 1.1.0 have no `topK`, and it was always 3.
- `mode` on `answer`: `rag` (the answer with retrieval) or `alone` (the model alone, no retrieval). When the reader asks the same question again, the Lab reuses the model alone's last answer and fires no `alone` event for it.
- `firstTokenMs` (number): from the start of the answer to its first token, which includes reading the prompt.
- `tokPerSec` (number): the writing speed after the first token, to one decimal place. It is 0 for an answer of one token.
- `stage` on `error`:
  - `gpu`: the GPU device didn't open
  - `load`: a model didn't load
  - `download`: a download stopped for any reason other than the reader cancelling it
  - `embed`: embedding the text or the question failed
  - `generate`: writing an answer failed

  A browser with no usable GPU fires `gpu` with `ready` false, not an `error`.
