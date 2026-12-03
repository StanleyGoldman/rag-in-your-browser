# RAG in your browser

Retrieval-augmented generation (RAG), run end to end in a browser tab. The Lab cuts your text into chunks, embeds them with a small embedding model ([all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2)), finds the chunks closest in meaning to your question, puts them into a prompt, and a small language model ([Qwen3 0.6B](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX)) writes the answer on your GPU. It then asks the same model the same question with no retrieval, so the two answers sit side by side. Nothing you paste leaves your browser.

It is the companion to the Post _RAG in your browser_ on [stanprogram.com](https://stanprogram.com/), which explains each stage. The Lab runs the models with [Transformers.js](https://github.com/huggingface/transformers.js) and ONNX Runtime Web, on WebGPU only: a browser without WebGPU gets a message saying so, and no slower fallback.

## Running it

You need Node 24 or later and a browser with WebGPU. To skip installing Node, use the dev container below.

```sh
make serve
```

Then open <http://localhost:8000/>. The page explains how to get the two models: download each from Hugging Face into the browser with a button, or pick folders you downloaded with the `hf` CLI.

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

## `make` targets

| Target                       | What it does                                                       |
| ---------------------------- | ------------------------------------------------------------------ |
| `make`                       | Lists the targets.                                                 |
| `make build`                 | Builds the Lab into `dist/`.                                       |
| `make serve`                 | Serves `dist/` on port 8000 and rebuilds when `src/` changes.      |
| `make check`                 | Type-checks, runs the tests (vitest), then builds. CI runs it too. |
| `make clean`                 | Removes `dist/`.                                                   |
| `make release VERSION=x.y.z` | Tags and publishes a release; see [Releasing](#releasing).         |

Each target installs the npm dependencies first when they're missing or out of date.

## What a build holds

```
dist/
├── lab.js       the Lab and Transformers.js, one ES module
├── lab.css      the Lab's styles
├── index.html   the page make serve shows, with shell.css
└── ort/         ONNX Runtime's WebAssembly, loaded at run time from beside lab.js
```

Every file is referenced by a relative URL, so a build runs under any path. `build.mjs` says why the ONNX Runtime files are laid out as they are.

## Releasing

```sh
make release VERSION=0.2.0
```

It stops, changing nothing, unless you're on `main` with no uncommitted or untracked files, `main` is the same commit as `origin/main` (it fetches to check), `v0.2.0` is a new tag, and something is committed since the last release. Then it runs `make check`, tags `v0.2.0`, pushes the tag and creates a GitHub Release (with the `gh` CLI, signed in) whose notes list the commit subjects since the previous tag. Work lands as direct pushes to `main`, so GitHub's own generated notes, which list pull requests, would be empty.

The blog runs a release by pinning its tag and building it from source.

## Which version a build is

The build stamps a version into `lab.js`, shown small at the foot of the Lab. It comes from `git describe`: `0.2.0` in a clean checkout of tag `v0.2.0`, `0.2.0-3-g<commit>` three commits after it, the commit alone before the first release, `-dirty` with uncommitted changes, and `unknown` outside a git checkout. Set `LAB_VERSION` to override it, for a build from a source archive: `LAB_VERSION=0.2.0 make build`.

## License

MIT, in [`LICENSE`](LICENSE). Transformers.js is Apache-2.0 and ONNX Runtime Web is MIT; both come from npm.
