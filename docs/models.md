# The models

The Lab uses two models: an embedder embeds the text and a generator writes the answers. Stage 1 lists the embedder first (step 1a) and the generator second (step 1b). By default these are all-MiniLM-L6-v2 (fp32, 91.1 MB) and Qwen3 0.6B (q4f16, 578.9 MB), about 670 MB in all, the pair the Post was written with. Each model's row in stage 1 has a menu of others to try.

This page lists the models, says why the list is what it is, and says how to get a model into the Lab: by a download in the Lab, or from a folder on your disk. [`using.md`](using.md) covers the rest of the page.

## The listed models

**Embedders (step 1a), all fp32:**

| Embedder | Hugging Face repo | Size | Numbers | Pooling | Labels |
| --- | --- | --- | --- | --- | --- |
| all-MiniLM-L6-v2 (default) | `Xenova/all-MiniLM-L6-v2` | 91.1 MB | 384 | mean | none |
| bge-small-en-v1.5 | `Xenova/bge-small-en-v1.5` | 133.8 MB | 384 | CLS | a question gets "Represent this sentence for searching relevant passages: " |
| snowflake-arctic-embed-xs | `Snowflake/snowflake-arctic-embed-xs` | 91.1 MB | 384 | CLS | as bge |
| multilingual-e5-small | `Xenova/multilingual-e5-small` | 487.4 MB | 384 | mean | "query: " and "passage: " |
| all-mpnet-base-v2 | `Xenova/all-mpnet-base-v2` | 436.5 MB | 768 | mean | none |
| nomic-embed-text-v1.5 | `nomic-ai/nomic-embed-text-v1.5` | 548.0 MB | 768 | mean | "search_query: " and "search_document: " |

**Generators (step 1b), all q4f16:**

| Generator | Hugging Face repo | Size | GPU memory it asks for |
| --- | --- | --- | --- |
| Qwen3 0.6B (default) | `onnx-community/Qwen3-0.6B-ONNX` | 578.9 MB | about 1 GB |
| SmolLM2 360M Instruct | `HuggingFaceTB/SmolLM2-360M-Instruct` | 274.8 MB | about 1 GB |
| LFM2 1.2B | `onnx-community/LFM2-1.2B-ONNX` | 763.9 MB | about 1.5 GB |
| Gemma 3 1B | `onnx-community/gemma-3-1b-it-ONNX` | 783.9 MB | about 1.5 GB |

Each entry in `GENERATORS` and `EMBEDDERS` (`src/logic.ts`) pins a Hugging Face repo to a commit, with every file's exact size, its dtype and, for an embedder, its pooling and the labels its model card asks for. The Lab adds those labels before the question and each chunk. Under each menu, a short blurb says who made the chosen model, its size in parameters and what sets it apart (`ABOUT` in `src/logic.ts`). The parameter counts come from the original repos on the Hub, and an embedder's input limit comes from its `sentence_bert_config.json`.

A different embedder can give vectors of another length: the Lab embeds the text again and the map says how many numbers there are.

The memory a generator asks for grows with its weights: about 1.75 times their size, in steps of half a GB and at least 1 GB (`memoryNeed` in `src/logic.ts`). Stage 1's gauge leaves room for it on its scale, and its warning on a device with little memory names it.

## Weights as external data, and the 1 GB limit

The two bigger generators keep their weights as external data: `onnx/model_q4f16.onnx` holds only the graph, and `onnx/model_q4f16.onnx_data` beside it holds the weights. A weights file of 1 GB or more in one piece doesn't load: ONNX Runtime copies it into its WebAssembly memory (4 GB at most) more than once, and session creation fails with `std::bad_alloc`. Llama 3.2 1B (1.2 GB, from `onnx-community/Llama-3.2-1B-Instruct-q4f16`) and Qwen3 1.7B (1.4 GB) failed this way in Firefox, so neither is on the list. When a load does fail with `std::bad_alloc`, the Lab says which of the two it likely is: one weights file too big to load, or a browser short of memory. Keep a model added to the list under about 600 MB per `.onnx` file.

## Why no listed model is fp16

No listed model is fp16. Transformers.js checks whether fp16 works by asking the browser for its default GPU, not the one the Lab opened, and refuses an fp16 model when that GPU lacks shader-f16. On a laptop with an NVIDIA and an Intel GPU, Chrome on Linux gave the NVIDIA one without shader-f16 while the Lab ran on the Intel one, so fp16 embedders failed with "The device (webgpu) does not support fp16". The Lab now explains that message. q4f16 doesn't go through that check.

## What was tried

**Tried in Chrome 158 on Linux** (Intel Xe-LPG GPU, on 2026-12-03), each with the one-file sample of the time (a made-up lighthouse, now `SAMPLE` in `src/test-gists.ts`) and the question "When did the storm wreck the boat shed?" (the answer, 1938, is in paragraph 4):

| Generator, with all-MiniLM-L6-v2 | Load | Answer with retrieval | Speed |
| --- | --- | --- | --- |
| Qwen3 0.6B | 2.1 s | "1938" | 20–28 tok/s |
| SmolLM2 360M Instruct | 0.9 s | "1939" | 27 tok/s |
| LFM2 1.2B | 1.0 s | "1938" | 15 tok/s |
| Gemma 3 1B | 1.7 s | a sentence from another paragraph | 12 tok/s |
| Qwen2.5 0.5B Instruct | 2.0 s | repeated words, no sentence | 17 tok/s |
| Llama 3.2 1B Instruct | 3.0 s | repeated words, no sentence | 12 tok/s |

Qwen2.5 0.5B Instruct (`onnx-community/Qwen2.5-0.5B-Instruct`) and Llama 3.2 1B Instruct (the split export, `onnx-community/Llama-3.2-1B-Instruct-ONNX`) load and run, but their output is broken on this GPU, likely from q4f16's 16-bit maths, so they're off the menu. They may work on another GPU, and either still loads from a folder.

| Embedder, with Qwen3 0.6B | Numbers | Paragraph 4's rank | Answer |
| --- | --- | --- | --- |
| all-MiniLM-L6-v2 | 384 | 1st | "1938" |
| bge-small-en-v1.5 | 384 | not in the top 3 | "the context doesn't say" |
| snowflake-arctic-embed-xs | 384 | not in the top 3 | "the context doesn't say" |
| multilingual-e5-small | 384 | 1st | "1938" |
| all-mpnet-base-v2 | 768 | 3rd | a sentence from another paragraph |
| nomic-embed-text-v1.5 | 768 | 1st | "November 1898", a date from another paragraph |

The question is the sample's hard one: it shares no word but "the" with its answer, so it tests meaning rather than keywords.

## Downloading in the Lab

This is the recommended way. Stage 1, Models, holds both models in one panel, a row each with a menu and a Download button that shows the chosen model's size. Pressing it fetches the model's files from Hugging Face, at its pinned commit, into the browser's private storage for the site, in a folder of its own (`models/<id>@<short commit>/`, such as `models/qwen3-0.6b@79346d3/`), so each model you download is kept apart and switching back loads it without the network. Nothing downloads until you press a button. The menus remember your choice in the browser's local storage.

- **Download** fetches the model and then loads it. On a later visit the button reads **Load**: the model is in the browser already, and pressing it loads it without the network.
- **Cancel** stops a download. The finished parts are kept, and the button then reads **Resume**, which goes on from where it stopped. The files are stored in parts of 32 MiB, so a resume starts at the last whole part.
- **Remove** deletes the chosen model only.

The two models load one at a time: one pressed while the other loads waits for it, so their weights never pass through ONNX Runtime's WebAssembly memory together. Loading a model in a step first unloads the one that step had, so only one generator and one embedder are ever on the GPU.

The storage belongs to the site, so each site that serves the Lab keeps its own copy of the models. [What the Lab keeps in your browser](using.md#what-the-lab-keeps-in-your-browser) says more, and how to clear it.

## Loading a folder you already have

If you use the Hugging Face CLI, the panel has one collapsed "Already have the files?" section with a folder picker for each model, and the hf command for the model chosen in each menu, which changes when the menu does. For the default models:

```sh
hf download Xenova/all-MiniLM-L6-v2 --revision 751bff37182d3f1213fa05d7196b954e230abad9 --include "*.json" --include "onnx/model.onnx*" --local-dir ~/Downloads/all-minilm-l6-v2
hf download onnx-community/Qwen3-0.6B-ONNX --revision 79346d370dfae34801d26993fda9ae2372900fd0 --include "*.json" --include "onnx/model_q4f16.onnx*" --local-dir ~/Downloads/qwen3-0.6b
```

Pick each model's folder, not a file in it. The Lab reads the files in the tab and sends nothing anywhere, though a browser may call the pick an "upload". After a pick, the list under the picker shows each file the Lab looked for, with its size or as missing. When the folder isn't the model's, the status says what it likely is: the other model's folder, the `onnx` folder inside the model's, a folder above the model's, a model folder with files missing, or no model folder at all.

The folder pickers take any Transformers.js model folder, not just the listed ones: `config.json`, `tokenizer.json` and `tokenizer_config.json` at the top, and weights in `onnx/`. The Lab takes the first format the folder has (the chosen model's first, then q4f16, q4, fp16, q8, fp32 for a generator, or fp32, q4f16, q4, q8, fp16 for an embedder), along with its external data files (`model_q4.onnx_data`, `_data_1`…). A generator needs a `chat_template` in `tokenizer_config.json`. An embedder takes its pooling from `1_Pooling/config.json` and its labels from the `prompts` in `config_sentence_transformers.json`, when it has them. A folder that holds one of the listed models file for file loads as that model, labels included. Without those two files, an embedder folder gets mean pooling and no labels, which loads but can retrieve worse: four of the six listed embedders come from `Xenova/` repos that ship neither file, so one of them at another commit falls back this way. After an embedder folder is picked, its list says which pooling and labels it loads with, and whether each came from the list, from the folder's file or is that guess.

Picking a folder doesn't work on phones.

## Adding a model to the list

1. Read the model's files and sizes at a commit from `https://huggingface.co/api/models/<repo>?blobs=true`. A generator needs a Transformers.js ONNX export with an `onnx/model_q4f16.onnx` file and a chat template in `tokenizer_config.json`. Keep each `.onnx` file under about 600 MB; a bigger model needs its weights as external data.
2. In `src/logic.ts`, add the model's short name to `ModelId` and an entry to `ABOUT`: its size in millions of parameters and a sentence or two on what it is.
3. Add a line to `GENERATORS` or `EMBEDDERS`, with the repo, the commit and each file's size in bytes. An embedder also takes its dtype, its pooling and the labels its model card asks for. The first entry of each list is the default.
4. Add the short name to the `choice` values in [`events.md`](events.md), since the usage events carry it.
5. Run `make check`, then load the model in the Lab on a real GPU and ask it something: the tests run on a fake runtime, so they can't tell whether a model's answers make sense. An fp16 model fails `make check`.
