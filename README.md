# RAG in your browser

Retrieval-augmented generation (RAG), run end to end in a browser tab. The Lab cuts your files into chunks, embeds them with a small embedding model ([all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2)), finds the chunks closest in meaning to your question, puts them into a prompt, and a small language model ([Qwen3 0.6B](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX)) writes the answer on your GPU. It then asks the same model the same question with no retrieval, so the two answers sit side by side. Nothing you paste leaves your browser.

## Your files

Stage 2 holds a list of named files, and the Lab chunks and searches all of them together. Add `.txt` and `.md` files or a whole folder from your disk, make a new file and write in it, or start from a sample: **One file** (a made-up lighthouse) or **Several files** (a made-up community garden's notes, in a folder). Click a file to open it in the editor, where you can rename it or change its text; ✕ removes it. A file you add under a name already in the list replaces it; a folder keeps its paths (`notes/calendar.md`), and its hidden files and folders (`.git`) are skipped. Step 4 says which file each chunk came from, and with more than one file the map in stage 3 colours each dot by its file, with a key. The files live only in the tab: a reload starts empty.

The map zooms with its + and − buttons, the mouse wheel or a pinch, and a drag moves around it; **Reset view** goes back to every chunk. The dots and labels keep their size as you zoom, so close dots spread apart.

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
- **Chrome on Linux:** open `chrome://flags`, set both **Unsafe WebGPU Support** (`#enable-unsafe-webgpu`) and **Vulkan** (`#enable-vulkan`) to Enabled, and press Relaunch. With the first alone, Chrome hands out only a GPU without `shader-f16`. The first also turns off Chrome's blocklist of GPUs for every site, so you may want to set both back to Default afterwards.
- **Firefox on Linux:** open `about:config`, set `dom.webgpu.enabled` to `true`, then quit Firefox fully and start it again. The Lab hasn't been tried all the way through in Firefox yet.
- **Phones:** best effort. The download works there, but the generator needs a GPU with `shader-f16` and about 1 GB of free memory, which many phones lack.

The same help is on the Lab's page, in stage 1, Models.

## Getting the models

The Lab uses two models: Qwen3 0.6B (q4f16, 578.9 MB) writes the answers and all-MiniLM-L6-v2 (91.1 MB) embeds the text.

**Download them in the Lab.** This is the recommended way. Stage 1, Models, holds both models in one panel, a row each with a Download button that shows the size. Pressing it fetches the model's files from Hugging Face, at a commit pinned in `src/logic.ts`, into the browser's private storage for the site. Nothing downloads until you press a button. A download can be cancelled and resumed later, a stored model loads next time without the network, and Remove deletes it.

**Or pick folders you already have.** If you use the Hugging Face CLI, the panel has one collapsed "Already have the files?" section with a folder picker for each model. These commands make the two folders:

```sh
hf download onnx-community/Qwen3-0.6B-ONNX --include "*.json" --include "onnx/model_q4f16*" --local-dir ~/Downloads/qwen3-0.6b
hf download Xenova/all-MiniLM-L6-v2 --include "*.json" --include "onnx/model.onnx" --local-dir ~/Downloads/all-minilm-l6-v2
```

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
├── lab.js       the Lab and Transformers.js, one ES module
├── lab.css      the Lab's styles: its colours as --lab-* custom properties, its fonts and its layout
├── fonts/       IBM Plex Sans and Mono (Latin-1 woff2), with their licence
├── index.html   the page make serve shows: the mount element, with shell.css
└── ort/         ONNX Runtime's WebAssembly, loaded at run time from beside lab.js
```

Every file is referenced by a relative URL, so a build runs under any path. `build.mjs` says why the ONNX Runtime files are laid out as they are. The output check, `tools/check-dist.mjs`, fails the build on any root-relative or off-origin URL in its HTML and CSS, on a URL that names no file in the build, on any inline style, on any `.mjs` file, on a font with no `LICENSE.txt` beside it, and on any colour in `lab.css` that doesn't come from a `--lab-*` custom property set there.

To put the Lab on a page of your own, see [`docs/embedding.md`](docs/embedding.md).

## The code

- `src/index.ts`: the entry point. It mounts the Lab into `#lab` on the real browser.
- `src/lab.ts`: `mount(element, runtime)`, which draws the Lab (`src/markup.ts`) and runs every stage.
- `src/runtime.ts`: everything that needs a GPU, the network or storage, behind one interface. Tests mount the Lab with a fake one (`src/fake-runtime.ts`), so the UI and its events are tested without a GPU.
- `src/logic.ts`: the pure logic: chunking files, ranking, the prompts, the map and its zoom, and the storage layout.
- `src/sample.ts`: the two samples, one file and several.
- `src/gpu.ts` picks the GPU, `src/store.ts` stores the downloaded models, `src/version.ts` shows the release the build was stamped with.
- `src/events.ts`: the usage events the Lab fires for its host page. [`docs/events.md`](docs/events.md) lists them and their fields.

## Releasing

```sh
make release VERSION=0.2.0
```

It stops, changing nothing, unless you're on `main` with no uncommitted or untracked files, `main` is the same commit as `origin/main` (it fetches to check), `v0.2.0` is a new tag, and something is committed since the last release. Then it runs `make check`, tags `v0.2.0`, pushes the tag and creates a GitHub Release (with the `gh` CLI, signed in) whose notes list the commit subjects since the previous tag. Work lands as direct pushes to `main`, so GitHub's own generated notes, which list pull requests, would be empty.

The blog runs a release by pinning its tag and building it from source.

## Publishing to GitHub Pages

`.github/workflows/pages.yml` publishes the Lab to <https://stanleygoldman.github.io/rag-in-your-browser/> on every push to `main`, on every release tag that `make release` pushes, and when you run the **pages** workflow by hand from the Actions tab. It runs `make check` and publishes `dist/` only if that passes. It fetches the full history and tags, so the published build shows its version: `0.2.0-3-g<commit>` after a push to `main`, and `0.2.0` once `v0.2.0` is released. The release publishes the same code that is already live, rebuilt so the page shows the release's version.

Every URL in a build is relative, so the Lab runs under the `/rag-in-your-browser/` path as it does at the root. GitHub Pages serves over HTTPS, which WebGPU needs.

The repository's Pages source must be set to **GitHub Actions** once (Settings → Pages → Build and deployment → Source), or with the `gh` CLI:

```sh
gh api -X POST repos/StanleyGoldman/rag-in-your-browser/pages -f build_type=workflow
```

The `github-pages` environment that GitHub makes lets only `main` deploy, so the run a release tag starts fails at its deploy job, and the page keeps the version it had. To let release tags deploy, add a rule for them:

```sh
gh api -X POST repos/StanleyGoldman/rag-in-your-browser/environments/github-pages/deployment-branch-policies -f name='v*' -f type=tag
```

## Which version a build is

The build stamps a version into `lab.js`, shown small at the foot of the Lab. It comes from `git describe`: `0.2.0` in a clean checkout of tag `v0.2.0`, `0.2.0-3-g<commit>` three commits after it, the commit alone before the first release, `-dirty` with uncommitted changes, and `unknown` outside a git checkout. Set `LAB_VERSION` to override it, for a build from a source archive: `LAB_VERSION=0.2.0 make build`.

## License

MIT, in [`LICENSE`](LICENSE). Transformers.js is Apache-2.0 and ONNX Runtime Web is MIT; both come from npm. The IBM Plex fonts in `src/fonts/` are under the SIL Open Font License 1.1, in [`src/fonts/LICENSE.txt`](src/fonts/LICENSE.txt), which every build ships beside them; [`src/fonts/README.md`](src/fonts/README.md) says which release they come from.
