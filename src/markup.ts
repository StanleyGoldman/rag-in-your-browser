// The Lab's markup, which mount() (lab.ts) draws into the host's element:
// every stage and the help that once lived in the blog's Hugo template and
// content file. No style="…" attributes and no <style>: hosts serve the Lab
// under a CSP without inline styles. tools/check-dist.mjs checks only the HTML
// a build ships, so lab.test.ts checks this markup once it's drawn. lab.ts
// finds each control by its id.

import { EMBEDDER, formatBytes, GENERATOR, modelSize, type ModelSpec } from "./logic";

/**
 * One model's row in stage 1's panel: its name, what it does and its size,
 * its buttons, then its two status lines (the download, the load). Each
 * button names the model by aria-describedby, since two rows read "Download".
 */
function model(id: string, spec: ModelSpec, name: string, does: string): string {
  const about = `aria-describedby="lab-${id}-name"`;
  return `<li class="lab-item">
<div class="lab-model">
<h3 id="lab-${id}-name">${spec.step}. ${name}</h3>
<p class="lab-model-does">${does} · ${formatBytes(modelSize(spec))}</p>
<p class="lab-model-btns"><button type="button" id="lab-${id}-download" class="lab-btn" ${about} disabled>Download</button><button type="button" id="lab-${id}-cancel" class="lab-btn" ${about} hidden>Cancel</button><button type="button" id="lab-${id}-remove" class="lab-btn" ${about} hidden>Remove</button></p>
</div>
<p id="lab-${id}-hub-status" class="lab-status" aria-live="polite">Waiting for WebGPU (step 1).</p>
<p><progress id="lab-${id}-hub-progress" class="lab-progress" max="1" value="0" hidden></progress></p>
<p id="lab-${id}-status" class="lab-status" aria-live="polite"></p>
<p><progress id="lab-${id}-progress" class="lab-progress" max="1" value="0" hidden></progress></p>
</li>`;
}

/** One model's part of the shared "pick their folders" section: the hf command that makes its folder, the folder's layout, and its picker. */
function folder(id: string, spec: ModelSpec, name: string, hf: string, tree: string): string {
  return `<h4>${name} (${formatBytes(modelSize(spec))})</h4>
<pre class="lab-cmd"><code>${hf}</code></pre>
<pre class="lab-tree">${tree}</pre>
<p><label for="lab-${id}-folder" class="lab-label">${name}'s folder</label> <input type="file" id="lab-${id}-folder" webkitdirectory multiple disabled aria-describedby="lab-${id}-status"></p>
<ul id="lab-${id}-check" class="lab-log lab-check"><li>Nothing picked yet.</li></ul>`;
}

const GENERATOR_TREE = `qwen3-0.6b/
├── config.json
├── generation_config.json
├── tokenizer.json
├── tokenizer_config.json
└── onnx/
    └── model_q4f16.onnx    about 570 MB`;

const EMBEDDER_TREE = `all-minilm-l6-v2/
├── config.json
├── tokenizer.json
├── tokenizer_config.json
└── onnx/
    └── model.onnx    about 90 MB`;

/** The stages, in order: each is a column of the strip and a pill in the header. */
const STAGES = ["Models", "Your text", "Chunks", "Ask and retrieve", "With retrieval", "The model alone"];
/** A stage's number, in a badge. */
const badge = (k: number) => `<span class="lab-n">${k}</span>`;
/** Stage `k`'s column: its numbered heading, then its body. */
const stage = (k: number, body: string, extraClass?: string) =>
  `<section class="lab-step${extraClass ? ` ${extraClass}` : ""}" id="lab-stage-${k}" aria-labelledby="lab-stage-${k}-title">
<h2 id="lab-stage-${k}-title">${badge(k)} ${STAGES[k - 1]}</h2>
${body}
</section>`;

/**
 * The Lab as six numbered stages on one sideways strip, the models first, with
 * a pill for each stage in the header. Stage 1 holds both models in one panel,
 * a row each, with one folder section for both; stage 3 is twice as wide as
 * the others, the map first and the chunking controls under it. The strip fills the element and scrolls
 * sideways; each stage scrolls on its own (lab.css).
 */
export const LAB_HTML = `<header class="lab-bar">
<h1 class="lab-title">RAG in your browser: the Lab</h1>
<nav class="lab-pills" aria-label="Stages">${STAGES.map((s, i) => `<a href="#lab-stage-${i + 1}" class="lab-pill" data-stage="${i + 1}">${badge(i + 1)} ${s}</a>`).join("")}</nav>
</header>
<div class="lab-strip">
${stage(
  1,
  `<p class="lab-hint">About 670 MB from Hugging Face, once. After that everything runs on your GPU, and nothing you paste leaves this tab.</p>
<p class="lab-desktop">Best on a desktop. The Lab needs a GPU with WebGPU. On a phone, use the Hugging Face downloads below (about 670 MB in all, Wi-Fi recommended), since picking a folder doesn't work there, and expect the model to need a GPU with shader-f16 and about 1 GB of free memory, which many phones lack.</p>
<div class="lab-gpu">
<p id="lab-gpu-status" class="lab-status">Checking for WebGPU…</p>
<ul id="lab-gpu-tried" class="lab-log"></ul>
<details id="lab-gpu-help" class="lab-help">
<summary>How to turn WebGPU on</summary>
<p>Chrome and Edge on Windows and macOS have WebGPU on already. On Linux it's behind settings, and a browser can report WebGPU as on while giving pages no GPU. These are what made the Lab run on a Linux laptop with an Intel GPU:</p>
<ul>
<li><strong>Chrome on Linux:</strong> open <code>chrome://flags</code>, set both <strong>Unsafe WebGPU Support</strong> (<code>#enable-unsafe-webgpu</code>) and <strong>Vulkan</strong> (<code>#enable-vulkan</code>) to Enabled, and press Relaunch. With the first alone, Chrome hands out only a GPU without shader-f16, and step 1 says no GPU can run the model. The first also turns off Chrome's list of GPUs it keeps WebGPU from for every site, so you may want to set both back to Default afterwards.</li>
<li><strong>Firefox on Linux:</strong> open <code>about:config</code>, set <code>dom.webgpu.enabled</code> to <code>true</code>, then quit Firefox fully and start it again. The Lab hasn't been tried all the way through in Firefox yet.</li>
</ul>
<p>After a change, reload this page: step 1 should say WebGPU is ready, and list a GPU with shader-f16.</p>
</details>
</div>
<div class="lab-models">
<p class="lab-hint"><strong>Recommended: download both from Hugging Face.</strong> <span id="lab-hub-about"></span> Nothing downloads until you press a button.</p>
<ol class="lab-checklist">
${model("gen", GENERATOR, "The generator", "writes the answer")}
${model("emb", EMBEDDER, "The embedder", "finds the passages")}
</ol>
<details class="lab-folder">
<summary>Already have the files? Pick their folders instead</summary>
<p>If you downloaded the models with the <a href="https://huggingface.co/docs/huggingface_hub/guides/cli">Hugging Face CLI</a>, nothing needs to download again. Pick each model's <strong>folder</strong>, not a file inside it: open it in the dialog and choose it. Other files in it are ignored. Your browser may ask whether to "upload" the files to this site. That's its wording for any folder picker: the Lab reads them here, in this tab, and sends nothing anywhere.</p>
${folder("gen", GENERATOR, "The generator", `hf download onnx-community/Qwen3-0.6B-ONNX --include "*.json" --include "onnx/model_q4f16*" --local-dir ~/Downloads/qwen3-0.6b`, GENERATOR_TREE)}
${folder("emb", EMBEDDER, "The embedder", `hf download Xenova/all-MiniLM-L6-v2 --include "*.json" --include "onnx/model.onnx" --local-dir ~/Downloads/all-minilm-l6-v2`, EMBEDDER_TREE)}
</details>
</div>
<p id="lab-storage" class="lab-hint" aria-live="polite"></p>
<details class="lab-more">
<summary>Every file the models asked for</summary>
<ol id="lab-requests" class="lab-log"></ol>
</details>`,
  "lab-stage-models",
)}
${stage(
  2,
  `<p>Every stage of retrieval-augmented generation (RAG) runs here, in this tab: cutting your text into chunks, finding the chunks closest in meaning to your question with a small embedding model (all-MiniLM-L6-v2), putting them into a prompt, and a small language model (Qwen3 0.6B) writing the answer on your GPU. Nothing you paste leaves your browser.</p>
<p><button type="button" id="lab-sample" class="lab-btn">Use the sample</button> or <label for="lab-file" class="lab-label">open a .txt or .md file</label> <input type="file" id="lab-file" accept=".txt,.md,.markdown,text/plain,text/markdown"> or paste below.</p>
<p id="lab-file-status" class="lab-hint" aria-live="polite"></p>
<p><label for="lab-text">The text to ask about. Blank lines separate paragraphs.</label></p>
<textarea id="lab-text" rows="12"></textarea>`,
)}
${stage(
  3,
  `<h3 class="lab-first">The map: every chunk, placed by meaning</h3>
<p id="lab-map-status" class="lab-mono" aria-live="polite">The map appears once the embedder is loaded (step 1b) and there's text (step 2).</p>
<figure class="lab-map">
<svg id="lab-map" viewBox="0 0 400 300" role="img" aria-labelledby="lab-map-caption"></svg>
<figcaption id="lab-map-caption" class="lab-hint">Each dot is a chunk, numbered as in step 4's lists. The embedder turns every chunk into 384 numbers; this map keeps only the two directions along which the chunks differ most (PCA), so it shows a rough sketch: chunks about similar things tend to sit close. <strong>Distance on the map isn't the score.</strong> The score is measured in all 384 numbers, so the closest dot to the question here isn't always the best match. The question is the ◆ Q, joined by lines to the 3 chunks retrieved, which are marked with their scores. Hover over a dot for its text.</figcaption>
</figure>
<div class="lab-chunking">
<h3>How the text is cut into chunks</h3>
<p class="lab-slider"><label for="lab-size" class="lab-label">Chunk size</label> <input type="range" id="lab-size" min="10" max="200" step="10" value="120" aria-describedby="lab-slider-hint"> <output id="lab-size-out" for="lab-size">120 words</output></p>
<p class="lab-slider"><label for="lab-overlap" class="lab-label">Overlap</label> <input type="range" id="lab-overlap" min="0" max="60" step="5" value="30" aria-describedby="lab-slider-hint"> <output id="lab-overlap-out" for="lab-overlap">30 words</output></p>
<p id="lab-slider-hint" class="lab-hint" aria-live="polite">A paragraph longer than the size is cut into windows that share the overlap's words. The overlap is at most half the size.</p>
<p id="lab-chunks" class="lab-hint" aria-live="polite">No text yet.</p>
<p id="lab-embed-text" class="lab-mono" aria-live="polite"></p>
</div>`,
  "lab-stage-chunks",
)}
${stage(
  4,
  `<p><label for="lab-question">Your question</label></p>
<p class="lab-ask-row"><input type="text" id="lab-question"> <button type="button" id="lab-ask" class="lab-btn lab-btn-primary" disabled>Ask</button></p>
<p id="lab-ask-hint" class="lab-hint" aria-live="polite">Load both models first (step 1).</p>
<p id="lab-embed-status" class="lab-mono" aria-live="polite"></p>
<h3>Retrieved: the 3 chunks closest in meaning to the question</h3>
<p class="lab-hint">The score is the cosine similarity of the chunk's embedding and the question's: 1 is the same meaning, 0 unrelated.</p>
<ol id="lab-retrieved" class="lab-log"></ol>
<details>
<summary>Every chunk, by score</summary>
<ol id="lab-ranked" class="lab-log"></ol>
</details>`,
)}
${stage(
  5,
  `<p class="lab-hint">Ask sends your question to the same model twice: once with the 3 retrieved chunks in front of it, once alone, as you'd ask a chatbot. Both have thinking off, the same 256-token limit and greedy decoding (the likeliest next token every time), so all that differs is the prompt: the chunks and the instruction to answer only from them. The GPU writes one answer at a time, the one with retrieval first.</p>
<p id="lab-stale" class="lab-hint lab-stale-note" hidden>The chunks changed since the answer with retrieval, and the lists in step 4 and the map in step 3 are for the new ones. Ask again for an answer from them. The model alone's answer still stands: it never saw the chunks.</p>
<section class="lab-side lab-side-rag" aria-labelledby="lab-rag-title">
<h4 id="lab-rag-title" class="lab-chip lab-chip-rag">With retrieval (RAG)</h4>
<p class="lab-hint">The model reads the 3 chunks retrieved in step 4, then your question.</p>
<p id="lab-rag-status" class="lab-status" aria-live="polite">Not asked yet.</p>
<p class="lab-sub">The answer</p>
<pre id="lab-answer" class="lab-out" aria-live="polite"></pre>
<p id="lab-speed" class="lab-mono"></p>
<p class="lab-sub">The prompt it sees</p>
<pre id="lab-prompt" class="lab-out"></pre>
</section>`,
  "lab-stage-answer",
)}
${stage(6, `<section class="lab-side lab-side-alone" aria-labelledby="lab-alone-title">
<h4 id="lab-alone-title" class="lab-chip lab-chip-alone">The model alone, no retrieval</h4>
<p class="lab-hint">The model gets only your question: no chunks, no instructions. Your text and the sliders don't change this answer.</p>
<p id="lab-alone-status" class="lab-status" aria-live="polite">Not asked yet.</p>
<p class="lab-sub">The answer</p>
<pre id="lab-alone-answer" class="lab-out" aria-live="polite"></pre>
<p id="lab-alone-speed" class="lab-mono"></p>
<p id="lab-alone-saved" class="lab-hint"></p>
<p class="lab-sub">The prompt it sees</p>
<pre id="lab-alone-prompt" class="lab-out"></pre>
</section>`, "lab-stage-answer")}
</div>`;
