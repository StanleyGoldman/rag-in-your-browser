---
# The Lab of the Post content/blog/rag-in-your-browser/ (CONTEXT.md, Lab), at
# /blog/rag-in-your-browser/lab/. A Post is a leaf bundle and can't hold a
# child page, so the Lab is a bundle of its own here, holding its TypeScript
# (lab/) and the vendored runtime (vendor/), and takes its URL from `url:`.
# layouts/lab/page.html renders it. A Draft while its Post is one: flip both
# together. See docs/ops/site-build.md#labs.
title: "RAG in your browser: the Lab"
description: "Retrieval-augmented generation run end to end in your browser: a small language model on WebGPU, answering from text you paste"
type: lab
post: /blog/rag-in-your-browser
url: /blog/rag-in-your-browser/lab/
date: 2026-12-02
draft: true
---

Every stage of retrieval-augmented generation (RAG) runs here, in this tab: picking the paragraphs that match your question, putting them into a prompt, and a small language model (Qwen3 0.6B) writing the answer on your GPU. Nothing you paste leaves your browser.

The model loads from a folder on your disk. Download it once (about 600 MB) with the [Hugging Face CLI](https://huggingface.co/docs/huggingface_hub/guides/cli):

```sh
hf download onnx-community/Qwen3-0.6B-ONNX --include "*.json" --include "onnx/model_q4f16*" --local-dir ~/Downloads/qwen3-0.6b
```
