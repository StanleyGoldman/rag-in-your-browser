# RAG in your browser

Retrieval-augmented generation (RAG), run end to end in a browser tab. The Lab cuts your files into chunks, embeds them with a small embedding model ([all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) by default), finds the chunks closest in meaning to your question, puts them into a prompt, and a small language model ([Qwen3 0.6B](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX) by default) writes the answer on your GPU. It then asks the same model the same question with no retrieval, so the two answers sit side by side. Nothing you paste leaves your browser; only a gist you ask for is fetched from GitHub.

- **Try it:** <https://stanleygoldman.github.io/rag-in-your-browser/>
- **Read the Post:** the Lab is the companion to the Post _RAG in your browser_ on [stanprogram.com](https://stanprogram.com/), which explains each stage.
- **It needs WebGPU.** The Lab runs the models with [Transformers.js](https://github.com/huggingface/transformers.js) and ONNX Runtime Web, on WebGPU only: a browser without WebGPU gets a message saying so, and no slower fallback. Chrome and Edge on Windows and macOS have WebGPU on already; [Browsers](#browsers) covers the rest.

![The Lab after the question "What was the launch price of Grand Theft Auto VI?" on the Grand Theft Auto VI sample: the header with the title, the chain of six stages lit green up to stage 3, the "What this is" fold, closed, and the round "i" button in the corner; stage 3's map of the chunks, with its zoom buttons above and its file key below, which shows 6 files, coloured by file over contour lines, a crowded area named in capitals, and dashed lines from the question (Q) to the 3 chunks it retrieved, 31, 24 and 30; and stage 4's panels for those 3 chunks, each with its score bar, file, how its place on the map compares with its score, and its text with the question's words marked.](docs/screenshot.png)

_Stages 3 and 4 after the question "What was the launch price of Grand Theft Auto VI?" on the Grand Theft Auto VI sample. The key under the map shows 6 files. The 3 chunks retrieved are chunk 31 (`sales.md` ¶3, score 0.908), chunk 24 (`release.md` ¶2, 0.898) and chunk 30 (`sales.md` ¶2, 0.896)._

The page is six numbered stages, side by side:

1. **Models:** get the embedder (step 1a) and the generator (step 1b).
2. **Your files:** add the text to search, or start from a sample.
3. **Chunks:** the Lab cuts the text into chunks, embeds them and draws them on a map.
4. **Ask and retrieve:** ask a question, and the embedder finds the 3 closest chunks.
5. **With retrieval:** the generator answers from those chunks.
6. **The model alone:** the same model answers the question alone.

[`docs/using.md`](docs/using.md) is the tour of the page: each stage, what the Lab keeps in your browser, the WebGPU help and what its messages mean. [`docs/models.md`](docs/models.md) lists the models and says how to load them. The releases are on [GitHub](https://github.com/StanleyGoldman/rag-in-your-browser/releases).

## Running it

You need Node 24 or later and a browser with WebGPU. To skip installing Node, use the dev container below.

```sh
make serve
```

Then open <http://localhost:8000/>.

`make serve` always uses port 8000: `build.mjs` sets it, and nothing overrides it. If another program holds the port, stop that program first. On Linux, `ss -ltnp 'sport = :8000'` shows which one it is.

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

`make serve`'s port 8000 is published on the host's loopback, so you open <http://localhost:8000/> in your own browser as usual. The container publishes no other port. The browser stays on the host because the Lab needs its GPU through WebGPU, and WebGPU only runs on a secure origin such as `localhost`.

The container works in your checkout, so `dist/` and `node_modules/` land beside the source as they would without it. On macOS or Windows, run `npm ci` again on the host before building outside the container: esbuild installs a binary for one platform at a time.

## Browsers

The Lab needs WebGPU and a real GPU with the `shader-f16` feature. It checks both first. It asks the browser for its high-performance GPU and then its low-power one, lists what each request returned, and takes the first real GPU (not a CPU fallback) with `shader-f16`. If none fits, it stops with a message.

- **Chrome and Edge on Windows and macOS** have WebGPU on already.
- **Chrome on Linux** needs the **Vulkan** flag set to Enabled in `chrome://flags`.
- **Firefox on Linux** needs `dom.webgpu.enabled` set to `true` in `about:config`.
- **Phones:** best effort. Many lack a GPU with `shader-f16` and the memory the generator needs.

[Browsers and WebGPU](docs/using.md#browsers-and-webgpu) in `docs/using.md` has the full steps for each browser, the note on laptops with two GPUs and a way to try the Lab with no GPU. When the check fails, stage 1 shows its own help with a tab for each browser.

## The models

The Lab uses two models: an embedder embeds the text and a generator writes the answers. By default these are all-MiniLM-L6-v2 (fp32, 91.1 MB) and Qwen3 0.6B (q4f16, 578.9 MB), about 670 MB in all, the pair the Post was written with. Each model's row in stage 1 has a menu of others to try: 6 embedders and 4 generators.

Nothing downloads until you press a model's Download button. The files come from Hugging Face, at a pinned commit, into the browser's private storage for the site, so a later visit loads them without the network. Each site keeps its own copy. A model folder you already have on disk loads too, with no download.

[`docs/models.md`](docs/models.md) has the list with each model's size and settings, what was tried and how it went, the rules for a model folder, and how to add a model to the list.

## `make` targets

| Target                       | What it does                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------ |
| `make`                       | Lists the targets.                                                                   |
| `make build`                 | Builds the Lab into `dist/`.                                                         |
| `make serve`                 | Serves `dist/` on port 8000 and rebuilds when `src/` changes.                        |
| `make check`                 | Type-checks, runs the tests (vitest), builds, then checks the build's output. CI runs it too. |
| `make clean`                 | Removes `dist/`.                                                                     |
| `make release VERSION=x.y.z` | Tags and publishes a release; see [Releasing](#releasing).                           |

`make build`, `make serve`, `make check` and `make release` install the npm dependencies first when they're missing or out of date. `make` alone and `make clean` don't.

## What a build holds

```
dist/
├── lab.js       the Lab, Transformers.js and D3's modules, one ES module
├── lab.css      the Lab's styles: its colours and type scale as --lab-* custom properties, its fonts and its layout
├── fonts/       IBM Plex Sans and Mono (Latin-1 woff2), with their licence
├── index.html   the page make serve shows: the mount element, with shell.css
├── shell.css    that page's own style, which only takes away the body's margin
└── ort/         ONNX Runtime's WebAssembly, loaded at run time from beside lab.js
```

Every file is referenced by a relative URL, so a build runs under any path. `build.mjs` says why the ONNX Runtime files are laid out as they are. The output check, `tools/check-dist.mjs`, fails the build on any root-relative or off-origin URL in its HTML and CSS, on a URL that names no file in the build, on any inline style, on any `.mjs` file and on a font with no `LICENSE.txt` beside it. In `lab.css` it also fails on any colour that doesn't come from a `--lab-*` custom property, on a `--lab-*` property that is used but never set there, and on any other custom property the file reads.

To put the Lab on a page of your own, see [`docs/embedding.md`](docs/embedding.md). `index.html` and `shell.css` are this repo's own host page, so a host leaves them out.

## The code

[`docs/architecture.md`](docs/architecture.md) walks through each RAG stage and the code behind it. In short:

- `src/index.ts`: the entry point. It mounts the Lab into `#lab` on the real browser.
- `src/lab.ts`: `mount(element, runtime)`, which draws the Lab (`src/markup.ts`) and runs every stage.
- `src/runtime.ts`: everything that needs a GPU, the network or storage, behind one interface. Tests mount the Lab with a fake one (`src/fake-runtime.ts`), so the UI and its events are tested without a GPU.
- `src/logic.ts`: the pure logic: chunking files, ranking, the prompts, the map's helpers, the model lists and the storage layout.
- `src/map.ts`: stage 3's map, drawn with D3. `src/areas.ts` names the map's crowded areas. `src/panels.ts`: stage 4's chunk panels.
- `src/test-gists.ts`: made-up texts for the tests, and two gists holding them that the fake runtime serves in place of GitHub.
- `src/gpu-memory.ts` counts the GPU memory the Lab is using, for stage 1's gauge.
- `src/gpu.ts` picks the GPU, `src/store.ts` stores the downloaded models, `src/version.ts` holds the release the build was stamped with.
- `src/events.ts`: the usage events the Lab fires for its host page. [`docs/events.md`](docs/events.md) lists them and their fields.
- `build.mjs` builds `dist/`, `tools/check-dist.mjs` checks it, and `release.mjs` cuts a release and works out the version a build is stamped with.
- `tools/wikipedia/` fetches the Wikipedia articles behind the samples, checks the summaries in `content/wikipedia/` and publishes them as gists. [`content/wikipedia/README.md`](content/wikipedia/README.md) says how.

## Making a change

Changes reach `main` through pull requests. A ruleset on `main` blocks direct pushes, force pushes and deleting the branch. It also requires the `check` workflow (`.github/workflows/check.yml`, which runs `make check`) to pass on the pull request. No approving review is needed, so you can merge once `check` is green, or turn on auto-merge to have GitHub merge it then. GitHub deletes the pull request's branch once it merges.

Run `make check` before each push. It is all that CI runs, and it needs no GPU: the tests mount the Lab on the fake runtime.

## Reporting a problem

Open an issue on [this repository](https://github.com/StanleyGoldman/rag-in-your-browser/issues). Say which build it was: the round "i" button at the right of the Lab's header opens a card with the version and a Copy button. Add the browser and its version, the operating system, and the lines stage 1 shows under its WebGPU check, which say what GPU each request returned.

## Releasing

```sh
make release VERSION=1.1.0
```

It stops, changing nothing, unless you're on `main` with no uncommitted or untracked files, `main` is the same commit as `origin/main` (it fetches to check), `v1.1.0` is a new tag, and something is committed since the last release. Then it runs `make check`, tags `v1.1.0`, pushes the tag and creates a GitHub Release (with the `gh` CLI, signed in) whose notes list the commit subjects since the previous tag, merge commits among them.

Pushing the tag starts a `pages` run. Check it afterwards:

```sh
gh run list --workflow pages.yml --limit 3
```

If the tag's run failed at its `deploy` job, the live page still shows the build from the last push to `main`, not the release's version. [Publishing to GitHub Pages](#publishing-to-github-pages) says why and how to fix it.

The blog runs a release by pinning its tag and building it from source.

## Publishing to GitHub Pages

`.github/workflows/pages.yml` publishes the Lab to <https://stanleygoldman.github.io/rag-in-your-browser/>. It runs on every push to `main`, on every release tag that `make release` pushes, and when you run the **pages** workflow by hand from the Actions tab. Its `build` job runs `make check` and uploads `dist/` only if that passes; its `deploy` job publishes the upload. The build fetches the full history and tags, so the published page shows its version: `1.0.0-3-g<commit>` when `main` is three commits past `v1.0.0`.

Every URL in a build is relative, so the Lab runs under the `/rag-in-your-browser/` path as it does at the root. GitHub Pages serves over HTTPS, which WebGPU needs.

The repository's Pages source must be set to **GitHub Actions** once (Settings → Pages → Build and deployment → Source), or with the `gh` CLI:

```sh
gh api -X POST repos/StanleyGoldman/rag-in-your-browser/pages -f build_type=workflow
```

**A release tag deploys only with one more rule.** The `github-pages` environment that GitHub makes lets only `main` deploy. Without a rule for tags, the run a release tag starts passes its `build` job and fails at its `deploy` job, and the live page keeps the build from the last push to `main`. That build was stamped before the tag existed, so it shows the release before, with a commit count (`1.0.0-12-g<commit>`), not the new release's version. To let release tags deploy, add a rule for them once:

```sh
gh api -X POST repos/StanleyGoldman/rag-in-your-browser/environments/github-pages/deployment-branch-policies -f name='v*' -f type=tag
```

This lists the rules the environment has:

```sh
gh api repos/StanleyGoldman/rag-in-your-browser/environments/github-pages/deployment-branch-policies
```

With the rule in place, a release publishes the same code that is already live, rebuilt so the page shows the release's version (`1.1.0`). For a release whose tag run failed before the rule was added, run that run again (`gh run rerun <run id>`), or run the **pages** workflow by hand on `main` while `main` is still the tag's commit: either build is stamped with the release's version.

## Which version a build is

The build stamps a version into `lab.js`, which every usage event carries. On the page, the round "i" button at the right of the header opens a card with the version, a button that copies it, and a link to that build on GitHub: the release's page for a release, the commit's page for a build between releases. The version comes from `git describe`: `1.0.0` in a clean checkout of tag `v1.0.0`, `1.0.0-3-g<commit>` three commits after it, the commit alone before the first release, `-dirty` with uncommitted changes, and `unknown` outside a git checkout. Set `LAB_VERSION` to override it, for a build from a source archive: `LAB_VERSION=1.0.0 make build`.

## License

MIT, in [`LICENSE`](LICENSE). Transformers.js is Apache-2.0, ONNX Runtime Web is MIT and the D3 modules are ISC; all come from npm. The IBM Plex fonts in `src/fonts/` are under the SIL Open Font License 1.1, in [`src/fonts/LICENSE.txt`](src/fonts/LICENSE.txt), which every build ships beside them; [`src/fonts/README.md`](src/fonts/README.md) says which release they come from.
