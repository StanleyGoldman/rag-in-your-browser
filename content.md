---
# The Lab of the Post content/blog/rag-in-your-browser/ (CONTEXT.md, Lab), at
# /blog/rag-in-your-browser/lab/. A Post is a leaf bundle and can't hold a
# child page, so the Lab is a bundle of its own here, holding its TypeScript
# (lab/) and the vendored runtime (vendor/), and takes its URL from `url:`.
# layouts/lab/page.html renders it. A Draft while its Post is one: flip both
# together. See docs/ops/site-build.md#labs.
title: "RAG in your browser: the Lab"
description: "Retrieval-augmented generation run end to end in your browser: embeddings find the passages, a small language model on WebGPU answers from them"
type: lab
post: /blog/rag-in-your-browser
url: /blog/rag-in-your-browser/lab/
date: 2026-12-02
draft: true
---

Every stage of retrieval-augmented generation (RAG) runs here, in this tab: cutting your text into chunks, finding the chunks closest in meaning to your question with a small embedding model (all-MiniLM-L6-v2), putting them into a prompt, and a small language model (Qwen3 0.6B) writing the answer on your GPU. Nothing you paste leaves your browser.

The two models load in step 2, one of two ways. Each has a button that downloads it from Hugging Face into this browser (579 MB and 91 MB), which is the only way on a phone. Or download them once with the [Hugging Face CLI](https://huggingface.co/docs/huggingface_hub/guides/cli) and pick their folders: the generator, about 600 MB,

```sh
hf download onnx-community/Qwen3-0.6B-ONNX --include "*.json" --include "onnx/model_q4f16*" --local-dir ~/Downloads/qwen3-0.6b
```

and the embedder, about 91 MB:

```sh
hf download Xenova/all-MiniLM-L6-v2 --include "*.json" --include "onnx/model.onnx" --local-dir ~/Downloads/all-minilm-l6-v2
```
