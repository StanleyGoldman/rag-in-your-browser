# RAG in your browser

Retrieval-augmented generation (RAG), run end to end in a browser tab. The Lab cuts your text into chunks, embeds them with a small embedding model ([all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2)), finds the chunks closest in meaning to your question, puts them into a prompt, and a small language model ([Qwen3 0.6B](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX)) writes the answer on your GPU. It then asks the same model the same question with no retrieval, so the two answers sit side by side. Nothing you paste leaves your browser.

It is the companion to the Post _RAG in your browser_ on [stanprogram.com](https://stanprogram.com/), which explains each stage. The Lab runs the models with [Transformers.js](https://github.com/huggingface/transformers.js) and ONNX Runtime Web, on WebGPU only: a browser without WebGPU gets a message saying so, and no slower fallback.

## Running it

You need Node 24 or later and a browser with WebGPU.

```sh
make serve
```

Then open <http://localhost:8000/>. The page explains how to get the two models: download each from Hugging Face into the browser with a button, or pick folders you downloaded with the `hf` CLI.

## `make` targets

| Target       | What it does                                                         |
| ------------ | -------------------------------------------------------------------- |
| `make`       | Lists the targets.                                                   |
| `make build` | Builds the Lab into `dist/`.                                         |
| `make serve` | Serves `dist/` on port 8000 and rebuilds on every change.            |
| `make check` | Type-checks, runs the tests (vitest), then builds. CI runs it too.   |
| `make clean` | Removes `dist/` and `node_modules/`.                                 |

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

## License

MIT, in [`LICENSE`](LICENSE). Transformers.js is Apache-2.0 and ONNX Runtime Web is MIT; both come from npm.
