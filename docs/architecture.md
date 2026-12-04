# Architecture

How the Lab runs retrieval-augmented generation (RAG) in a browser tab, stage by stage, and which code does each part. The Post _RAG in your browser_ on [stanprogram.com](https://stanprogram.com/) explains the ideas; this page says where they live in the code. For using the Lab, see [`using.md`](using.md); for the models and how to get them, [`models.md`](models.md).

## The pipeline

The Lab draws six numbered stages side by side, and each one is a step of the pipeline (`STAGES` in `src/markup.ts` gives each a short name and a heading):

```
1 Models            load an embedder (1a) and a generator (1b) onto the GPU
2 Your files        the reader's text, as a list of named files
3 Chunks            cut the files into chunks, embed each one, map them
4 Ask and retrieve  embed the question, rank the chunks, keep the top k (3 to start)
5 With retrieval    build a prompt from those chunks and write an answer
6 The model alone   ask the same model the same question with no chunks
```

A new file, slider value or Cut at choice runs stage 3 again: it re-chunks and re-embeds the text. Stage 4's count only redraws the ranking already made. Each Ask runs stages 4 to 6.

## The files

| File | What it holds |
| --- | --- |
| `src/index.ts` | The entry point: `mount(#lab, realRuntime())`. |
| `src/lab.ts` | `mount(element, runtime)`: draws the Lab and wires every stage. It alone finds the controls in the Lab's markup; `map.ts` and `panels.ts` draw into the elements it hands them. |
| `src/markup.ts` | The Lab's HTML, `LAB_HTML`, and the stage names. |
| `src/logic.ts` | The pure logic: chunking, cosine and ranking, the prompts, PCA and the map's helpers (its scale, height, labels, ranks and contour colours), the question's words, the model list, and the download's storage layout. No DOM, no GPU. |
| `src/map.ts` | `createMap`: stage 3's map, drawn with D3 as SVG, with its zoom, motion and hover. |
| `src/areas.ts` | The map's areas: which chunks each contour ring holds, and the words that name it. Pure, like `logic.ts`. |
| `src/panels.ts` | `createPanels`: stage 4's chunk panels, one per chunk. |
| `src/runtime.ts` | The `Runtime` interface: everything that needs a GPU, the network or storage. `realRuntime()` is the browser and Transformers.js. |
| `src/fake-runtime.ts` | A `Runtime` for the tests: fake models, no GPU. |
| `src/gpu.ts` | Picks the WebGPU adapter the models run on. |
| `src/gpu-memory.ts` | Counts the GPU memory the Lab's buffers use, for stage 1's gauge. |
| `src/store.ts` | Stores downloaded models in the browser's private file system (OPFS). |
| `src/events.ts` | The usage events the Lab fires for its host page ([`events.md`](events.md)). |
| `src/test-gists.ts` | Made-up texts for the tests, and two gists holding them that the fake runtime serves in place of GitHub. |
| `src/version.ts` | The release the build was stamped with, and the GitHub page that shows that build's code. |
| `src/lab.css` | The Lab's styles, its colours as `--lab-*` custom properties, and the `@font-face` rules for `src/fonts/`. |
| `index.html`, `src/shell.css` | The host page `make serve` shows, and its styles. Not part of the Lab. |
| `build.mjs` | Bundles the Lab with esbuild into `dist/` and copies ONNX Runtime's WebAssembly beside it. |
| `tools/check-dist.mjs` | Checks a build: relative URLs only, each naming a file in the build; no inline styles; no `.mjs`; the fonts' `LICENSE.txt` beside them; colours only from `--lab-*`. |
| `release.mjs` | `make release`: checks the checkout, runs `make check`, tags, pushes the tag, creates the GitHub Release, then runs the pages workflow on `main` and watches it deploy. Also `labVersion`, the version `build.mjs` stamps into a build. |
| `tools/wikipedia/` | Makes the sample gists: fetches each article, cuts its sections, checks the summaries and publishes them ([`content/wikipedia/README.md`](../content/wikipedia/README.md)). |

## The seam: `Runtime`

`mount` takes a `Runtime` (`src/runtime.ts`) and never imports Transformers.js, WebGPU or OPFS itself. The real page passes `realRuntime()`. The tests (`src/lab.test.ts`, `src/events.test.ts`) pass `fakeRuntime()` and run the whole Lab in happy-dom: loading, chunking, asking and every event, with no GPU.

A `Runtime` gives the Lab:

- `gpu`: `navigator.gpu`, or nothing.
- `deviceMemory` and `storageEstimate`: what the browser says about the device's memory and the site's storage, for stage 1's notes.
- `userAgent`: the browser's name for itself, which picks the tab the WebGPU help opens on.
- `loadGenerator` and `loadEmbedder`: a model from a set of files, as a `Generator` (chat template, token count, streamed greedy generation) or an `Embedder` (normalized vectors).
- `store`: the downloaded models in OPFS (`src/store.ts`).
- `configure`: Transformers.js's settings, among them the `fetch` every model file request goes through.
- `fetch` and `watchResources`: the network, and a list of what the page loads, which the Lab filters to the models' files (`modelResource`).

Pure logic stays in `src/logic.ts` and `src/areas.ts`, tested on their own in `src/logic.test.ts` and `src/areas.test.ts`.

## Stage 1: Models

**The GPU.** `pickAdapter` (`src/gpu.ts`) asks WebGPU for a high-performance and a low-power adapter and takes the first real one (not a fallback rasterizer) with the `shader-f16` feature, which the q4f16 generator needs. `mount` opens a device on it and hands that device to ONNX Runtime for both models, since ONNX Runtime's own pick could be a GPU without `shader-f16`. With no adapter that fits, the Lab says why and stops: there is no WebAssembly fallback. The help under the check has a tab per browser and opens on the reader's (`helpTab` in `src/logic.ts`).

**The model list.** `GENERATORS` and `EMBEDDERS` (`src/logic.ts`) pin each model to a Hugging Face repo and commit, with every file's size, its dtype and, for an embedder, its pooling and its query and passage labels. `modelStep` in `src/lab.ts` draws one model's row: its menu, Download, Cancel, Remove and the folder picker. The embedder's row comes first (step 1a), since the chunks' embeddings, the map and retrieval all depend on it; the generator's is step 1b. Each menu's choice is kept in `localStorage`.

**Where the files come from.** The Lab never lets Transformers.js reach the network for a model. It sets `allowRemoteModels: false` and a `localModelPath` of `/models/`, and its own `fetch` answers each `/models/<name>/<file>` request from a `Map` of `Blob`s it holds in memory (`folders` in `mount`; `modelPath` in `src/logic.ts` reads the URL). Every request shows in the stage's request list. The `Map` is filled one of three ways:

- **Download** (`download` in `src/store.ts`): fetches each file from `huggingface.co` at the pinned commit into OPFS, under `models/<name>@<short commit>/` (`storeFolder`), in 32 MiB parts (`PART_SIZE`) so a cancelled download resumes where it stopped. `complete.json` is written last. `storedState`, `resumePlan` and `hubOffer` in `src/logic.ts` decide what the buttons offer.
- **Stored**: a model already downloaded loads from OPFS with no network.
- **Folder**: the reader picks a model folder from disk. `folderModel` and `checkFolder` (`src/logic.ts`) match it to a listed model or read an unlisted one's settings from its own files.

**Loading.** `realRuntime().loadGenerator` and `loadEmbedder` call Transformers.js's `pipeline` on WebGPU with the model's dtype. ONNX Runtime's WebAssembly loads from `ort/` beside `lab.js` (`wasmPaths`, set from `import.meta.url`). The two models load one at a time: one pressed while the other loads waits in line, so their weights never pass through ONNX Runtime's WebAssembly memory together. Loading a model in a step first frees the one that step had.

**The memory gauge.** `watchBuffers` (`src/gpu-memory.ts`) wraps the device's `createBuffer` and counts each buffer's bytes until it is destroyed or collected, under the model loading when it was made or under the working space a run needs. WebGPU tells a page nothing about the GPU's own memory, so the gauge shows only what the Lab uses.

## Stage 2: Your files

The reader's text is a list of `Doc`s (`{ name, text }`) in `mount`: pasted into a new file, added from `.txt` and `.md` files or a folder (`readFiles`), added from a GitHub gist (`readGist`: `gistId`, `gistFiles` and `gistProblem` in `src/logic.ts` read the link and the API's answer), or taken from a sample, a gist pinned in `SAMPLE_GISTS` (`src/logic.ts`) that `readGist` loads in place of the files. `showSamplePrompts` writes stage 2's hint and the questions from a gist's description (`gistQuestions`) under it. `drawDocs` draws the list and `showDoc` the editor. Nothing is stored: a reload starts empty.

## Stage 3: Chunks

**Chunking.** `chunkDocs` (`src/logic.ts`) chunks each file with `chunkText` and numbers the chunks across them all. The box under the map, "How the text is chunked", sets the three options. **Cut at** (`by`, a `ChunkBy`) says where the text is cut first: at blank lines only (`paragraph`, the default, `splitParagraphs`), or at Markdown headings too (`heading`, `splitSections`). Cut by heading, a heading line (`#` to `######`) ends the paragraph before it and is not a chunk itself; every paragraph under it carries the heading path, outermost first and joined by ` › ` (`HEADING_JOIN`), in its `heading` field. A fenced code block is one paragraph, and a `#` in it is not a heading. Then the size applies: a chunk never crosses a paragraph or a file; a paragraph of up to `size` words is one chunk, and a longer one becomes windows of `size` words that overlap by `overlap`, each window keeping the paragraph's headings. The sliders set both (`CHUNK_DEFAULTS`: 120 and 30 words, cut at blank lines; the size runs from 10 to 200 words, `SIZE_RANGE`; `clampOverlap` keeps the overlap at most half the size). A chunk's `text` and `words` are its paragraph's words alone; `chunkInput` puts its headings on a line before them, and that is what the embedder reads and the prompt holds. `rechunk` in `src/lab.ts` runs on every change, and the chunks are embedded again when the reader releases a slider or picks another Cut at.

**Embedding.** `embedChunks` sends each chunk's `chunkInput` to the embedder 16 at a time, with the embedder's passage label in front of each (`embedInputs`). The embedder returns one normalized vector per chunk (384 numbers for MiniLM). One embedding run is shared by the map and Ask (`embeddings`), and the embedder takes one call at a time (`embedQueue`), so the map's run and a question's never overlap. A run whose chunks changed under it is dropped.

**The map.** `pca` (`src/logic.ts`) projects the vectors to two axes by power iteration, so chunks close in meaning sit close on the map. `drawMap` in `src/lab.ts` hands the points to `createMap` (`src/map.ts`), which draws them with D3 as SVG: graph paper, contour lines where chunks crowd (`d3-contour`, coloured sparse to crowded by `reliefStep` and the `.lab-relief-*` classes), one colour per file, and the question as a ◆ with dashed lines to the retrieved chunks (the scene's `topK`) once one is asked. The map has no axes, since PCA's directions mean nothing a reader can name. Instead `src/areas.ts` names up to 5 crowded areas (`namedAreas`) from the words their chunks use more than the rest of the text does (`distinctiveWords`), and the map writes each name's first 2 words on its area. Hovering the map outlines the innermost contour ring under the pointer (`areaAt`), fades the dots outside it and writes its words, its chunk count and how crowded it is (`crowding`) in place of the name. `d3-zoom` handles the wheel, dragging, pinching and the zoom buttons; `placeLabels` keeps the numbers from overlapping, at the same size at any zoom. Dots glide to new places when the chunks change, and a new question flies in and draws its lines, all on `d3-timer`; under "reduce motion" each change is drawn at once. A click on a dot calls `pinChunk` in `src/lab.ts`, which marks the dot (`pin` in `src/map.ts`) and its panel (`pin` in `src/panels.ts`) until a second click, a click on the empty map or Esc; the strip doesn't move. The map fills stage 3's width and is 0.7 as tall, but no taller than the stage shows below the map's top (`mapHeight`), so Q and its chunks show without scrolling the stage; it's measured again when the window or the intro fold changes the stage's height. No inline style: positions are SVG attributes, colours classes in `lab.css`.

## Stage 4: Ask and retrieve

The Ask handler in `mount` embeds the question with the embedder's query label, then `rank` (`src/logic.ts`) scores every chunk by `cosine` to the question, best first. The best k go into the prompt, k being stage 4's "Chunks retrieved" slider (`topK` in `mount`: `TOP_K`, 3, to start; 1 to 8, `TOP_K_RANGE`). `drawMap` then shows every chunk's panel (`createPanels`, `src/panels.ts`): the best k large, the rest by score, each with its score bar, file and place, its headings when cut by heading, its place on the map (`mapRanks`, `mapAgreement`) and its text with the question's words marked (`questionWords`, `markWords`). The map gains its Q. Hovering a dot lights its panel and a panel its dot. Moving the slider after a question ranks the same chunks again with the new k, without embedding anything: the large panels, the map's lines and every "3 chunks" in the page's text (`.lab-topk`) follow it.

## Stage 5: With retrieval

`buildMessages` (`src/logic.ts`) makes the chat: a system message (`SYSTEM_PROMPT`: answer only from the context) and one user message holding the three chunks and the question. `write` in `src/lab.ts` shows the prompt text the model reads, from its chat template with thinking off, counts its tokens, then streams the answer greedily (at most 256 new tokens), and reports the time to the first token and the tokens per second.

When the chunks change after an answer (new text, a slider value or a Cut at choice) and are embedded again, or stage 4's count moves off the one the answer was written with (`askedTopK`), `markStale` in `src/lab.ts` dims the prompt and the answer and shows a note to ask again: that answer came from chunks the map and the panels no longer show. Stage 6's answer stays as it is, since it never saw the chunks. The next Ask clears the note, and so does moving the count back to the one the answer was written with, while the chunks are the same.

## Stage 6: The model alone

`buildAloneMessages` asks the same model the same question with no context, through the same `write`, after the first answer: the GPU writes one answer at a time. Decoding is greedy, so the same question gives the same answer, and `aloneReusable` reuses the last one instead of writing it again. `aloneSaved` says what skipping retrieval saved: its time, the shorter prompt and how much sooner the first token came.

## Around the stages

- **Usage events.** `usage` (`src/events.ts`) fires a `rag-in-your-browser:usage` event on `window` at each step: the GPU check, loads, downloads, chunking, asks, answers and errors. Their data are counts, timings and values from fixed lists, never anything the reader typed. [`events.md`](events.md) lists them.
- **The header.** Above the stages: the title, a pill for each stage, the About card's button and the "What this is" fold. The fold starts open. Once the reader closes it, it stays closed on later visits (`rag-in-your-browser:intro-closed` in `localStorage`) until they open it again.
- **The look.** `src/lab.css` styles only `.lab` and `lab-*` classes, with every colour from a `--lab-*` custom property and IBM Plex from `src/fonts/`. [`embedding.md`](embedding.md) covers putting a build on another page.
- **The version.** `build.mjs` stamps `git describe` into `lab.js` (`labVersion` in `release.mjs`): `1.0.0` in a build of the tag `v1.0.0`, `1.0.0-3-g<commit>` three commits later. Every usage event carries it (`src/events.ts`). The page shows it only in the About card: the round "i" button at the right of the header (`src/markup.ts`) opens a popover that lists the version, linked to that build on GitHub (`versionUrl`), the repository (`REPO`) and its issues.
- **The samples.** Stage 2's samples are public gists of Wikipedia summaries, pinned by id and revision in `SAMPLE_GISTS`. Their text is in `content/wikipedia/`, and `tools/wikipedia/` fetches, cuts, checks and publishes them. `tools/wikipedia/samples.test.mjs` (in `make check`) fails when a pin and its gist's record (`gist.json`) disagree. [`content/wikipedia/README.md`](../content/wikipedia/README.md) has the steps.
- **Releases.** `make release VERSION=x.y.z` runs `release.mjs`. It refuses unless the checkout is a clean `main` in step with `origin/main` and the tag is new, then runs `make check`, tags `vx.y.z`, pushes the tag, creates the GitHub Release, then runs the pages workflow on `main` and watches it deploy. The Release's notes are the commit subjects since the previous version tag (`releaseNotes`), merge commits among them. `.github/workflows/pages.yml` publishes `main` to GitHub Pages, on each push and when run on `main`; only `main` deploys, so the page never rolls back to an older tag.
