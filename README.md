# RAG in your browser

Retrieval-augmented generation (RAG), run end to end in a browser tab. The Lab cuts your files into chunks, embeds them with a small embedding model ([all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) by default), finds the chunks closest in meaning to your question, puts them into a prompt, and a small language model ([Qwen3 0.6B](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX) by default) writes the answer on your GPU. It then asks the same model the same question with no retrieval, so the two answers sit side by side. Nothing you paste leaves your browser; only a gist you ask for is fetched from GitHub.

![The Lab after a question about the Grand Theft Auto VI sample: the header with the title, the chain of six stages lit green up to stage 3, the "What this is" fold, closed, and the About button in the corner; stage 3's map of the chunks, with its zoom buttons above and its file legend below, coloured by file over contour lines, a crowded area named in capitals, and dashed lines from the question (Q) to the 3 chunks it retrieved; and stage 4's panels for those 3 chunks, each with its score bar, file, how its place on the map compares with its score, and its text with the question's words marked.](docs/screenshot.png)

_Stages 3 to 6 after the question "When is the water shut off for the winter?" on the several-file sample, run on WebGPU in Chrome. With retrieval the model answers November, from `notes/calendar.md`; alone, in stage 6, it guesses December._

## Your files

Stage 2 holds a list of named files, and the Lab chunks and searches all of them together. Add `.txt` and `.md` files or a whole folder from your disk, add the `.txt` and `.md` files of a GitHub gist (paste its link or id; a secret gist works from its link), make a new file and write in it, or start from a sample. Each sample is a public GitHub gist of 6 or 7 Markdown files summarizing a Wikipedia article (CC BY-SA 4.0) on a subject the default generator doesn't know, mostly from 2025 and 2026, such as Artemis II, the 2026 FIFA World Cup or Wordle; picked from the **Start from a sample** menu, which starts on Grand Theft Auto VI (the first entry in `SAMPLE_GISTS`); it replaces the files, and the questions from its description are listed under the files' hint, each in a numbered row with an **Ask** button that puts it in step 4, asks it and shows the map in step 3, where the question's ◆ lands. A gist's description gives its questions after `Try:`, split by `|`: `Hurricane Melissa (2025). Try: Which island did it hit first? | How strong was it?`. `SAMPLE_GISTS` in `src/logic.ts` lists the samples, each pinned to a gist revision, so editing a gist doesn't change the Lab until the pin moves. Click a file to open it in the editor, where you can rename it or change its text; ✕ removes it. A file you add under a name already in the list replaces it; a folder keeps its paths (`notes/calendar.md`), and its hidden files and folders (`.git`) are skipped. A gist's files go in a folder named for it (`gist-octocat-6cad326/notes.md`, or the sample's title for a sample); the Lab asks GitHub's API for it without signing in, which GitHub allows 60 times an hour per IP address. Step 4 says which file each chunk came from, and with more than one file the map in stage 3 colours each dot by its file, with a key. The files live only in the tab: a reload starts empty.

The map is drawn with [D3](https://d3js.org/): contour lines show where chunks crowd, teal where they're few to orange where they're most. It zooms with its + and − buttons, the mouse wheel or a pinch, and a drag moves around it; **Reset view** goes back to the whole map, whose edges keep a margin around the outermost contour rings rather than stopping at the farthest dots. The dots and labels keep their size as you zoom, so close dots spread apart. The contour lines are worked out from the whole map's view, so zooming only makes the same rings larger; fitting them inside the frame scales the rings with the dots and never works them out again, so their size doesn't feed back into the fit. The map has no axes, since the two directions PCA keeps mean nothing a reader can name. Instead the crowded areas carry place names in capitals: the two words their chunks share most that the rest of the text uses less, leaving out words found in nearly every file, such as a sample's subject or its licence line (`src/areas.ts`). Hovering an area outlines it, washes it pale so its name reads over the contour lines, fades the dots outside it and names it in place, with how many chunks it holds, how crowded it is and whether the question landed in it. The area is the innermost contour ring under the pointer, so it narrows as you move toward a summit; on a named place's own ring it has the words the name came from, and further in its words describe the smaller group. The area stays outlined and named while the pointer crosses its dots. Hovering a dot shows a card beside it: its file, how it starts, which area it sits in, its 3 nearest dots and whether it was retrieved; its score and text stay in its panel. Hovering a file in the key under the map lights its dots, and hovering a dot lights its file in the key. Stage 4 shows a panel for every chunk: the 3 retrieved large, then the rest by score, each with its score, file, where the map puts it and its text with the question's words marked. Hovering a dot lights its panel, and a panel its dot; clicking a dot (not dragging the map) pins it and its panel: the dot turns blue with a pulse, the panel gets a blue outline and a "Picked on the map" badge, and stage 4's own list scrolls to the panel if it's out of sight, while the strip stays where it is. The pin holds while you hover elsewhere; a second click on the dot, a click on the empty map or Esc removes it. The pills turn green up to the stage you're on.

It is the companion to the Post _RAG in your browser_ on [stanprogram.com](https://stanprogram.com/), which explains each stage. The Lab runs the models with [Transformers.js](https://github.com/huggingface/transformers.js) and ONNX Runtime Web, on WebGPU only: a browser without WebGPU gets a message saying so, and no slower fallback.

## Running it

You need Node 24 or later and a browser with WebGPU. To skip installing Node, use the dev container below.

```sh
make serve
```

Then open <http://localhost:8000/>.

### In a dev container

`.devcontainer/devcontainer.json` gives you Node 24 (the version CI uses), `make` and `git` without installing Node yourself. You need Docker and either an editor that opens dev containers (VS Code with the Dev Containers extension) or the [devcontainer CLI](https://github.com/devcontainers/cli):

```sh
npm install -g @devcontainers/cli
```

From the checkout, start the container (the first start pulls the image and runs `npm ci`), then run any `make` target in it:

```sh
devcontainer up --workspace-folder .
devcontainer exec --workspace-folder . make check
devcontainer exec --workspace-folder . make serve
```

`make serve`'s port 8000 is published on the host's loopback, so you open <http://localhost:8000/> in your own browser as usual. The browser stays on the host because the Lab needs its GPU through WebGPU, and WebGPU only runs on a secure origin such as `localhost`.

The container works in your checkout, so `dist/` and `node_modules/` land beside the source as they would without it. On macOS or Windows, run `npm ci` again on the host before building outside the container: esbuild installs a binary for one platform at a time.

## Browsers

The Lab needs WebGPU and a real GPU with the `shader-f16` feature. It checks both first, lists every GPU the browser offered, and stops with a message if none fits.

- **Chrome and Edge on Windows and macOS** have WebGPU on already.
- **Chrome on Linux:** keep **Use graphics acceleration when available** on in `chrome://settings/system`. Open `chrome://flags`, set **Vulkan** (`#enable-vulkan`) to Enabled, and press Relaunch. If the Lab still finds no GPU, set **Unsafe WebGPU Support** (`#enable-unsafe-webgpu`) to Enabled too. `chrome://gpu` lists, under Dawn Info, each GPU WebGPU can use and whether it has `shader-f16`.
- **Firefox on Linux:** open `about:config`, set `dom.webgpu.enabled` to `true`, then quit Firefox fully and start it again. Keep **Use hardware acceleration when available** on, under Performance in Settings.
- **Laptops with two GPUs:** the Lab uses whichever one offers `shader-f16`. Chrome 158 on Linux leaves it off for an Nvidia RTX 5090 Laptop GPU (its Vulkan driver has 16-bit maths, but Dawn doesn't expose the feature), so the Lab runs on the built-in Intel GPU.
- **Phones:** best effort. The download works there, but the generator needs a GPU with `shader-f16` and about 1 GB of free memory, which many phones lack.
- **Anything else:** [enablegpu.com](https://enablegpu.com/) tests WebGPU in the browser and has a guide for each browser, and one for Linux.

The same help is on the Lab's page, in stage 1, Models, with a tab for each browser. It opens on the tab for the browser reading it (`helpTab` in `src/logic.ts`, from the user agent).

**To try the Lab with no GPU:** in Chrome, turn off **Use graphics acceleration when available** and relaunch: stage 1 lists `none` for both GPUs. With **Unsafe WebGPU Support** on as well, Chrome offers SwiftShader instead, a CPU stand-in without `shader-f16`, and the Lab refuses it. In Firefox, set `dom.webgpu.enabled` to `false` and restart.

Once WebGPU is ready, stage 1 shows a gauge of the GPU memory the Lab is using: the total, a part for each model and one for the working space a run needs (the KV cache and scratch), and the peak so far, on a scale with room past what the chosen generator needs. WebGPU doesn't tell a page how much memory the GPU has or has free, so the gauge can't show that. It counts only the Lab's own buffers: both models run on the one device the Lab opens, and the Lab wraps that device's `createBuffer` to count each buffer until it's destroyed or collected. The models load in turn, so a buffer counts under the model that was loading when it was made, or under the working space when none was. ONNX Runtime pools and reuses freed buffers, so the split is a sketch; the total is exact.

## Getting the models

The Lab uses two models: a generator writes the answers and an embedder embeds the text. By default these are Qwen3 0.6B (q4f16, 578.9 MB) and all-MiniLM-L6-v2 (fp32, 91.1 MB), the pair the Post was written with. Each model's row in stage 1 has a menu of others to try:

| Generator (q4f16) | Size | Embedder | Size | Numbers | Pooling | Labels |
| --- | --- | --- | --- | --- | --- | --- |
| Qwen3 0.6B (default) | 578.9 MB | all-MiniLM-L6-v2 (default, fp32) | 91.1 MB | 384 | mean | none |
| SmolLM2 360M Instruct | 274.8 MB | bge-small-en-v1.5 (fp32) | 133.8 MB | 384 | CLS | a question gets "Represent this sentence for searching relevant passages: " |
| LFM2 1.2B | 763.9 MB | snowflake-arctic-embed-xs (fp32) | 91.1 MB | 384 | CLS | as bge |
| Gemma 3 1B | 783.9 MB | multilingual-e5-small (fp32) | 487.4 MB | 384 | mean | "query: " and "passage: " |
| | | all-mpnet-base-v2 (fp32) | 436.5 MB | 768 | mean | none |
| | | nomic-embed-text-v1.5 (fp32) | 548.0 MB | 768 | mean | "search_query: " and "search_document: " |

Each entry in `GENERATORS` and `EMBEDDERS` (`src/logic.ts`) pins a Hugging Face repo to a commit, with every file's exact size, its dtype and, for an embedder, its pooling and the labels its model card asks for. The Lab adds those labels before the question and each chunk. Under each menu, a short blurb says who made the chosen model, its size in parameters and what sets it apart (`ABOUT` in `src/logic.ts`). The parameter counts come from the original repos on the Hub, and an embedder's input limit comes from its `sentence_bert_config.json`.

The two bigger generators keep their weights as external data: `onnx/model_q4f16.onnx` holds only the graph, and `onnx/model_q4f16.onnx_data` beside it holds the weights. A weights file of 1 GB or more in one piece doesn't load: ONNX Runtime copies it into its WebAssembly memory (4 GB at most) more than once, and session creation fails with `std::bad_alloc`. Llama 3.2 1B (1.2 GB, from `onnx-community/Llama-3.2-1B-Instruct-q4f16`) and Qwen3 1.7B (1.4 GB) failed this way in Firefox, so neither is on the list. When a load does fail with `std::bad_alloc`, the Lab says which of the two it likely is. Keep a model added to the list under about 600 MB per `.onnx` file. To add a model, read its files and sizes at a commit from `https://huggingface.co/api/models/<repo>?blobs=true`. A different embedder can give vectors of another length: the Lab embeds the text again and the map says how many numbers there are. The memory the stage 1 note asks for grows with the generator's weights (about 1.75 times their size, at least 1 GB).

No listed model is fp16. Transformers.js checks whether fp16 works by asking the browser for its default GPU, not the one the Lab opened, and refuses an fp16 model when that GPU lacks shader-f16. On a laptop with an NVIDIA and an Intel GPU, Chrome on Linux gave the NVIDIA one without shader-f16 while the Lab ran on the Intel one, so fp16 embedders failed with "The device (webgpu) does not support fp16". The Lab now explains that message. q4f16 doesn't go through that check.

**Tried in Chrome 158 on Linux** (Intel Xe-LPG GPU, on 2026-12-03), each with the one-file sample of the time (a made-up lighthouse, now `SAMPLE` in `src/test-gists.ts`) and the question "When did the storm wreck the boat shed?" (the answer, 1938, is in paragraph 4):

| Generator, with all-MiniLM-L6-v2 | Load | Answer with retrieval | Speed |
| --- | --- | --- | --- |
| Qwen3 0.6B | 2.1 s | "1938" | 20–28 tok/s |
| SmolLM2 360M Instruct | 0.9 s | "1939" | 27 tok/s |
| LFM2 1.2B | 1.0 s | "1938" | 15 tok/s |
| Gemma 3 1B | 1.7 s | a sentence from another paragraph | 12 tok/s |
| Qwen2.5 0.5B Instruct | 2.0 s | repeated words, no sentence | 17 tok/s |
| Llama 3.2 1B Instruct | 3.0 s | repeated words, no sentence | 12 tok/s |

Qwen2.5 0.5B Instruct (`onnx-community/Qwen2.5-0.5B-Instruct`) and Llama 3.2 1B Instruct (the split export, `onnx-community/Llama-3.2-1B-Instruct-ONNX`) load and run, but their output is broken on this GPU, likely from q4f16's 16-bit math, so they're off the menu. They may work on another GPU, and either still loads from a folder.

| Embedder, with Qwen3 0.6B | Numbers | Paragraph 4's rank | Answer |
| --- | --- | --- | --- |
| all-MiniLM-L6-v2 | 384 | 1st | "1938" |
| bge-small-en-v1.5 | 384 | not in the top 3 | "the context doesn't say" |
| snowflake-arctic-embed-xs | 384 | not in the top 3 | "the context doesn't say" |
| multilingual-e5-small | 384 | 1st | "1938" |
| all-mpnet-base-v2 | 768 | 3rd | a sentence from another paragraph |
| nomic-embed-text-v1.5 | 768 | 1st | "November 1898", a date from another paragraph |

The question is the sample's hard one: it shares no word but "the" with its answer, so it tests meaning rather than keywords.

**Download them in the Lab.** This is the recommended way. Stage 1, Models, holds both models in one panel, a row each with a menu and a Download button that shows the chosen model's size. Pressing it fetches the model's files from Hugging Face, at its pinned commit, into the browser's private storage for the site, in a folder of its own (`models/<name>@<commit>/`), so each model you download is kept apart and switching back loads it without the network. Nothing downloads until you press a button. A download can be cancelled and resumed later, and Remove deletes the chosen model only. The two models load one at a time: one pressed while the other loads waits for it, so their weights never pass through ONNX Runtime's WebAssembly memory together. Loading a model in a step first unloads the one that step had, so only one generator and one embedder are ever on the GPU. The menus remember your choice in the browser's local storage.

**Or pick folders you already have.** If you use the Hugging Face CLI, the panel has one collapsed "Already have the files?" section with a folder picker for each model, and the hf command for the model chosen in each menu, which changes when the menu does. For the default models:

```sh
hf download onnx-community/Qwen3-0.6B-ONNX --revision 79346d370dfae34801d26993fda9ae2372900fd0 --include "*.json" --include "onnx/model_q4f16.onnx*" --local-dir ~/Downloads/qwen3-0.6b
hf download Xenova/all-MiniLM-L6-v2 --revision 751bff37182d3f1213fa05d7196b954e230abad9 --include "*.json" --include "onnx/model.onnx*" --local-dir ~/Downloads/all-minilm-l6-v2
```

The folder pickers take any Transformers.js model folder, not just the listed ones: `config.json`, `tokenizer.json` and `tokenizer_config.json` at the top, and weights in `onnx/`. The Lab takes the first format the folder has (the chosen model's first, then q4f16, q4, fp16, q8, fp32 for a generator, or fp32, fp16, q8, q4f16, q4 for an embedder), along with its external data files (`model_q4.onnx_data`, `_data_1`…). A generator needs a `chat_template` in `tokenizer_config.json`. An embedder takes its pooling from `1_Pooling/config.json` and its labels from the `prompts` in `config_sentence_transformers.json`, when it has them. A folder that holds one of the listed models file for file loads as that model, labels included. Without those two files, an embedder folder gets mean pooling and no labels, which loads but can retrieve worse: four of the six listed embedders come from `Xenova/` repos that ship neither file, so one of them at another commit falls back this way. After an embedder folder is picked, its list says which pooling and labels it loads with, and whether each came from the list, from the folder's file or is that guess.

Picking a folder doesn't work on phones.

## `make` targets

| Target                       | What it does                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------ |
| `make`                       | Lists the targets.                                                                   |
| `make build`                 | Builds the Lab into `dist/`.                                                         |
| `make serve`                 | Serves `dist/` on port 8000 and rebuilds when `src/` changes.                        |
| `make check`                 | Type-checks, runs the tests (vitest), builds, then checks the build's output. CI runs it too. |
| `make clean`                 | Removes `dist/`.                                                                     |
| `make release VERSION=x.y.z` | Tags and publishes a release; see [Releasing](#releasing).                           |

Each target installs the npm dependencies first when they're missing or out of date.

## What a build holds

```
dist/
├── lab.js       the Lab, Transformers.js and D3's modules, one ES module
├── lab.css      the Lab's styles: its colours and type scale as --lab-* custom properties, its fonts and its layout
├── fonts/       IBM Plex Sans and Mono (Latin-1 woff2), with their licence
├── index.html   the page make serve shows: the mount element, with shell.css
└── ort/         ONNX Runtime's WebAssembly, loaded at run time from beside lab.js
```

Every file is referenced by a relative URL, so a build runs under any path. `build.mjs` says why the ONNX Runtime files are laid out as they are. The output check, `tools/check-dist.mjs`, fails the build on any root-relative or off-origin URL in its HTML and CSS, on a URL that names no file in the build, on any inline style, on any `.mjs` file, on a font with no `LICENSE.txt` beside it, and on any colour in `lab.css` that doesn't come from a `--lab-*` custom property set there.

To put the Lab on a page of your own, see [`docs/embedding.md`](docs/embedding.md).

## The code

[`docs/architecture.md`](docs/architecture.md) walks through each RAG stage and the code behind it. In short:

- `src/index.ts`: the entry point. It mounts the Lab into `#lab` on the real browser.
- `src/lab.ts`: `mount(element, runtime)`, which draws the Lab (`src/markup.ts`) and runs every stage.
- `src/runtime.ts`: everything that needs a GPU, the network or storage, behind one interface. Tests mount the Lab with a fake one (`src/fake-runtime.ts`), so the UI and its events are tested without a GPU.
- `src/logic.ts`: the pure logic: chunking files, ranking, the prompts, the map's helpers, and the storage layout.
- `src/map.ts`: stage 3's map, drawn with D3. `src/panels.ts`: stage 4's chunk panels.
- `src/test-gists.ts`: made-up texts for the tests, and two gists holding them that the fake runtime serves in place of GitHub.
- `src/gpu-memory.ts` counts the GPU memory the Lab is using, for stage 1's gauge.
- `src/gpu.ts` picks the GPU, `src/store.ts` stores the downloaded models, `src/version.ts` holds the release the build was stamped with.
- `src/events.ts`: the usage events the Lab fires for its host page. [`docs/events.md`](docs/events.md) lists them and their fields.

## Making a change

Changes reach `main` through pull requests. A ruleset on `main` blocks direct pushes, force pushes and deleting the branch. It also requires the `check` workflow (`.github/workflows/check.yml`, which runs `make check`) to pass on the pull request. No approving review is needed, so you can merge once `check` is green, or turn on auto-merge to have GitHub merge it then. GitHub deletes the pull request's branch once it merges.

## Releasing

```sh
make release VERSION=0.2.0
```

It stops, changing nothing, unless you're on `main` with no uncommitted or untracked files, `main` is the same commit as `origin/main` (it fetches to check), `v0.2.0` is a new tag, and something is committed since the last release. Then it runs `make check`, tags `v0.2.0`, pushes the tag and creates a GitHub Release (with the `gh` CLI, signed in) whose notes list the commit subjects since the previous tag.

Last, it runs the **pages** workflow on `main` and watches it until it deploys, so the live page shows `0.2.0`. It fails, saying so, if that run fails; the release itself stands, and `gh workflow run pages.yml --ref main` retries the deploy. If a merge lands on `main` in the minute between the tag and the deploy, the page is built from that newer commit and shows a version after `0.2.0`; the release says which commit it deployed.

The blog runs a release by pinning its tag and building it from source.

## Publishing to GitHub Pages

`.github/workflows/pages.yml` publishes the Lab to <https://stanleygoldman.github.io/rag-in-your-browser/> on every push to `main`, and when the **pages** workflow is run on `main`, by hand from the Actions tab or by `make release`. It runs `make check` and publishes `dist/` only if that passes. It fetches the full history and tags, so the published build shows its version: `0.2.0-3-g<commit>` after a push to `main`, and `0.2.0` once `v0.2.0` is released. The release publishes the same code that is already live, rebuilt so the page shows the release's version. The page always shows `main`'s version, so the next merge after a release makes it `0.2.0-1-g<commit>` again.

Only `main` deploys. The `github-pages` environment that GitHub makes allows no other branch or tag, and that's kept on purpose: a deploy from a tag would publish that tag's commit, which could be older than what `main` already published, and roll the page back. Releases reach the page through the run on `main` that `make release` starts.

Every URL in a build is relative, so the Lab runs under the `/rag-in-your-browser/` path as it does at the root. GitHub Pages serves over HTTPS, which WebGPU needs.

The repository's Pages source must be set to **GitHub Actions** once (Settings → Pages → Build and deployment → Source), or with the `gh` CLI:

```sh
gh api -X POST repos/StanleyGoldman/rag-in-your-browser/pages -f build_type=workflow
```

## Which version a build is

The build stamps a version into `lab.js`, which every usage event carries. On the page, the round "i" button at the right of the header opens a card with the version, a button that copies it, and a link to that build on GitHub. It comes from `git describe`: `0.2.0` in a clean checkout of tag `v0.2.0`, `0.2.0-3-g<commit>` three commits after it, the commit alone before the first release, `-dirty` with uncommitted changes, and `unknown` outside a git checkout. Set `LAB_VERSION` to override it, for a build from a source archive: `LAB_VERSION=0.2.0 make build`.

## License

MIT, in [`LICENSE`](LICENSE). Transformers.js is Apache-2.0, ONNX Runtime Web is MIT and the D3 modules are ISC; all come from npm. The IBM Plex fonts in `src/fonts/` are under the SIL Open Font License 1.1, in [`src/fonts/LICENSE.txt`](src/fonts/LICENSE.txt), which every build ships beside them; [`src/fonts/README.md`](src/fonts/README.md) says which release they come from.
