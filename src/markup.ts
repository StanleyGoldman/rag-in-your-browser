// The Lab's markup, which mount() (lab.ts) draws into the host's element:
// every stage and the help that once lived in the blog's Hugo template and
// content file. No style="…" attributes and no <style>: hosts serve the Lab
// under a CSP without inline styles. tools/check-dist.mjs checks only the HTML
// a build ships, so lab.test.ts checks this markup once it's drawn. lab.ts
// finds each control by its id.

import { VERSION, versionUrl } from "./version";
import { aboutSize, EMBEDDER, EMBEDDERS, folderTree, formatBytes, GENERATOR, GENERATORS, hfCommand, memoryNeed, modelBlurb, modelSize, type ModelSpec } from "./logic";

/** A menu entry: the model's name and its download's size. */
export const optionLabel = (spec: ModelSpec) => `${spec.name} · ${formatBytes(modelSize(spec))}`;

/**
 * One model's row in stage 1's panel: its name and what it does, its menu of
 * the listed models (the default chosen; lab.ts picks the remembered one),
 * its buttons, then its two status lines (the download, the load). Each
 * button names the model by aria-describedby, since two rows read "Download".
 */
function model(id: string, list: readonly ModelSpec[], name: string, does: string): string {
  const about = `aria-describedby="lab-${id}-name"`;
  const spec = list[0];
  return `<li class="lab-item">
<div class="lab-model">
<h3 id="lab-${id}-name">${spec.step}. ${name}</h3>
<p class="lab-model-does">${does}</p>
<p class="lab-model-pick"><label for="lab-${id}-choice" class="lab-label">Model</label> <select id="lab-${id}-choice" class="lab-select">${list.map((s) => `<option value="${s.id}">${optionLabel(s)}</option>`).join("")}</select></p>
<p id="lab-${id}-about" class="lab-model-about">${modelBlurb(spec)}</p>
<p class="lab-model-btns"><button type="button" id="lab-${id}-download" class="lab-btn" ${about} disabled>Download</button><button type="button" id="lab-${id}-cancel" class="lab-btn" ${about} hidden>Cancel</button><button type="button" id="lab-${id}-remove" class="lab-btn" ${about} hidden>Remove</button></p>
</div>
<p id="lab-${id}-hub-status" class="lab-status" aria-live="polite">Waiting for WebGPU (step 1).</p>
<p><progress id="lab-${id}-hub-progress" class="lab-progress" max="1" value="0" hidden></progress></p>
<p id="lab-${id}-status" class="lab-status" aria-live="polite"></p>
<p><progress id="lab-${id}-progress" class="lab-progress" max="1" value="0" hidden></progress></p>
</li>`;
}

/** One model's part of the shared "pick their folders" section: the hf command that makes the chosen model's folder, the folder's layout, and its picker. lab.ts redraws the first three when the menu changes. */
function folder(id: string, spec: ModelSpec, name: string): string {
  return `<h4>${name}: <span id="lab-${id}-folder-name">${spec.name} (${formatBytes(modelSize(spec))})</span></h4>
<pre class="lab-cmd"><code id="lab-${id}-hf">${hfCommand(spec)}</code></pre>
<pre id="lab-${id}-tree" class="lab-tree">${folderTree(spec)}</pre>
<p><label for="lab-${id}-folder" class="lab-label">${name}'s folder</label> <input type="file" id="lab-${id}-folder" webkitdirectory multiple disabled aria-describedby="lab-${id}-status"></p>
<ul id="lab-${id}-check" class="lab-log lab-check"><li>Nothing picked yet.</li></ul>`;
}

/** The two default models' download, in all, for the hints until lab.ts fills in the chosen ones'. */
const DEFAULT_TOTAL = aboutSize(modelSize(GENERATOR) + modelSize(EMBEDDER));

/** The stages, in order: each is a column of the strip, with a heading that says what happens there, and a pill in the header with a short name. */
const STAGES = [
  { pill: "Models", title: "Get the two models" },
  { pill: "Your files", title: "Add the text to search" },
  { pill: "Chunks", title: "Cut the text into chunks" },
  { pill: "Ask and retrieve", title: "Ask, and find the closest chunks" },
  { pill: "With retrieval", title: "The answer from those chunks" },
  { pill: "The model alone", title: "The answer without them" },
];
/** A stage's number, in a badge. */
const badge = (k: number) => `<span class="lab-n">${k}</span>`;
/** Stage `k`'s column: its numbered heading, then its body. */
const stage = (k: number, body: string, extraClass?: string) =>
  `<section class="lab-step${extraClass ? ` ${extraClass}` : ""}" id="lab-stage-${k}" aria-labelledby="lab-stage-${k}-title">
<h2 id="lab-stage-${k}-title">${badge(k)} ${STAGES[k - 1].title}</h2>
${body}
</section>`;

/**
 * The Lab as six numbered stages on one sideways strip, the models first,
 * under a header that never scrolls: the title, a pill for each stage and an
 * "i" button whose card names the build's version (version.ts), then
 * what the Lab is (the RAG overview, the download's size, the desktop note) in
 * a fold that starts open, so a reader can close it to give the stages the
 * height. Stage 1 holds both models in one panel,
 * a row each, with one folder section for both; stage 3 is twice as wide as
 * the others, the map first and the chunking controls under it. Stages 5 and 6
 * share one grid (.lab-pair), so their intros, answers and prompts line up row
 * for row. The strip fills the element and scrolls sideways; each stage scrolls
 * on its own, but 5 and 6 scroll together (lab.css).
 */
export const LAB_HTML = `<header class="lab-bar">
<div class="lab-bar-row">
<h1 class="lab-title">RAG in your browser</h1>
<nav class="lab-pills" aria-label="Stages">${STAGES.map((s, i) => `<a href="#lab-stage-${i + 1}" class="lab-pill" data-stage="${i + 1}">${badge(i + 1)} ${s.pill}</a>`).join("")}</nav>
<button type="button" id="lab-about-btn" class="lab-about-btn" popovertarget="lab-about" aria-label="About this Lab">i</button>
<div id="lab-about" class="lab-about" popover>
<p><strong>RAG in your browser</strong></p>
<p class="lab-hint">Version <span id="lab-about-version" class="lab-mono">${VERSION}</span> <button type="button" id="lab-about-copy" class="lab-btn lab-about-copy">Copy</button></p>
<p class="lab-hint"><a href="${versionUrl(VERSION)}" target="_blank" rel="noopener">This build on GitHub</a></p>
</div>
</div>
<details class="lab-intro" open>
<summary>What this is</summary>
<div class="lab-intro-body">
<p>This Lab runs retrieval-augmented generation (RAG) end to end in this tab. You give it some text (step 2), and it cuts the text into chunks (step 3). When you ask a question (step 4), a small embedding model, the embedder, finds the chunks closest in meaning to it. A small language model, the generator, then answers from those chunks (step 5), and once more from the question alone, so you can compare (step 6). Step 1 gets those two models.</p>
<p class="lab-hint">About <span class="lab-total">${DEFAULT_TOTAL}</span> from Hugging Face, once. After that, everything runs on your GPU. Nothing you paste leaves this tab.</p>
<p class="lab-hint lab-desktop">Best on a desktop. The Lab needs a GPU with WebGPU. On a phone, use the Hugging Face downloads in step 1, since picking a folder doesn't work there. They're about <span class="lab-total">${DEFAULT_TOTAL}</span> in all, so use Wi-Fi. The generator needs a GPU with shader-f16 and about <span class="lab-need">${memoryNeed(GENERATOR)} GB</span> of free memory, which many phones lack.</p>
</div>
</details>
</header>
<div class="lab-strip">
${stage(
  1,
  `<div class="lab-gpu lab-well">
<p id="lab-gpu-status" class="lab-status">Checking for WebGPU…</p>
<ul id="lab-gpu-tried" class="lab-log"></ul>
<details id="lab-gpu-help" class="lab-help">
<summary>How to turn WebGPU on</summary>
<p>Chrome and Edge on Windows and macOS have WebGPU on already. On Linux it's behind settings, and a browser can report WebGPU as on while giving pages no GPU. These are what made the Lab run on a Linux laptop with an Intel GPU:</p>
<ul>
<li><strong>Chrome on Linux:</strong> open <code>chrome://flags</code>, set both <strong>Unsafe WebGPU Support</strong> (<code>#enable-unsafe-webgpu</code>) and <strong>Vulkan</strong> (<code>#enable-vulkan</code>) to Enabled, and press Relaunch.</li>
<li><strong>Firefox on Linux:</strong> open <code>about:config</code>, set <code>dom.webgpu.enabled</code> to <code>true</code>, then quit Firefox fully and start it again. The Lab hasn't been tried all the way through in Firefox yet.</li>
</ul>
<p>After a change, reload this page: step 1 should say WebGPU is ready, and list a GPU with shader-f16.</p>
</details>
</div>
<div id="lab-mem" class="lab-mem lab-well" hidden>
<p class="lab-mem-head"><span id="lab-mem-title" class="lab-label">GPU memory the Lab is using</span> <span id="lab-mem-total" class="lab-status lab-mono">0 B</span></p>
<div class="lab-mem-bar"><svg id="lab-mem-bar" viewBox="0 0 1000 14" preserveAspectRatio="none" role="img" aria-labelledby="lab-mem-title lab-mem-total">${["generator", "embedder", "working"].map((p) => `<rect class="lab-mem-${p}" y="0" height="14" x="0" width="0"></rect>`).join("")}</svg></div>
<p class="lab-mem-scale"><span>0</span><span id="lab-mem-max"></span></p>
<ul class="lab-mem-parts">
<li id="lab-mem-row-generator"><span class="lab-mem-key lab-mem-generator" aria-hidden="true"></span>The generator (step 1a) <span class="lab-mono"></span></li>
<li id="lab-mem-row-embedder"><span class="lab-mem-key lab-mem-embedder" aria-hidden="true"></span>The embedder (step 1b) <span class="lab-mono"></span></li>
<li id="lab-mem-row-working"><span class="lab-mem-key lab-mem-working" aria-hidden="true"></span>Working space for answers and embeddings <span class="lab-mono"></span></li>
</ul>
<p class="lab-hint">Peak so far <span id="lab-mem-peak" class="lab-mono">0 B</span>. WebGPU doesn't tell a page how much memory the GPU has or has free, so this counts only what the Lab puts on it, each part by the model that was loading when it was made.</p>
</div>
<div class="lab-models lab-well">
<p class="lab-hint"><strong>Recommended: download both from Hugging Face.</strong> Nothing downloads until you press a button. Each model comes from huggingface.co at a fixed version, and the large files from its CDN (hf.co), which sees your IP address as with any download. Each model you download stays in this browser until you press its Remove, so switching back to it doesn't download it again. <span id="lab-memory-warning"></span></p>
<ol class="lab-checklist">
${model("gen", GENERATORS, "The generator", "writes the answer")}
${model("emb", EMBEDDERS, "The embedder", "finds the passages")}
</ol>
<details class="lab-folder">
<summary>Already have the files? Pick their folders instead</summary>
<p>Models you fetched with the <a href="https://huggingface.co/docs/huggingface_hub/guides/cli">Hugging Face CLI</a> load from disk, with no download. Pick each model's <strong>folder</strong>, not a file in it: open the folder in the dialog, then choose it. The Lab ignores other files there. Your browser may ask whether to "upload" the files. That's its word for any folder picker. The Lab reads them in this tab and sends nothing anywhere.</p>
<p>Any Transformers.js model folder works here, not only the ones in the menus: config.json, tokenizer.json and tokenizer_config.json at the top, and the weights in onnx/ (model_q4f16.onnx for a generator, model.onnx for an embedder, or another format the folder has), with its .onnx_data file beside it if it has one: LFM2 1.2B and Gemma 3 1B keep their weights there. A generator needs a chat template. An embedder takes its pooling from 1_Pooling/config.json and the labels it puts before your question and each chunk from config_sentence_transformers.json; a folder without them gets mean pooling and no labels, which still works but may find worse passages. The list under each picker says which it used. Below are the commands for the models chosen in the menus.</p>
${folder("gen", GENERATOR, "The generator")}
${folder("emb", EMBEDDER, "The embedder")}
</details>
</div>
<p id="lab-storage" class="lab-hint" aria-live="polite"></p>
<details class="lab-more">
<summary>Every file the models asked for</summary>
<ol id="lab-requests" class="lab-log"></ol>
</details>`,
)}
${stage(
  2,
  `<p>This is the text the Lab searches, and the only place the answer in step 5 may come from. Start from a sample, or add your own files.</p>
<div id="lab-samples" class="lab-well lab-samples">
<p class="lab-row"><label for="lab-sample-choice" class="lab-label">Start from a sample</label> <select id="lab-sample-choice" class="lab-select"></select> <button type="button" id="lab-sample-load" class="lab-btn">Use the sample</button></p>
<p class="lab-hint">Each sample is a GitHub gist of Wikipedia text, and replaces the files below.</p>
</div>
<div class="lab-well lab-files">
<p class="lab-row"><button type="button" id="lab-new" class="lab-btn">New file</button> <button type="button" id="lab-add-files" class="lab-btn">Add files</button> <button type="button" id="lab-add-folder" class="lab-btn">Add a folder</button> <button type="button" id="lab-clear" class="lab-btn" disabled>Remove all</button></p>
<p class="lab-row lab-gist-row"><label for="lab-gist" class="lab-label">From a GitHub gist</label> <input type="text" id="lab-gist" autocomplete="off" spellcheck="false" placeholder="gist.github.com/… or its id"> <button type="button" id="lab-gist-load" class="lab-btn" disabled>Add the gist</button></p>
<input type="file" id="lab-file" accept=".txt,.md,.markdown,text/plain,text/markdown" multiple hidden>
<input type="file" id="lab-folder" webkitdirectory multiple hidden>
<p id="lab-file-status" class="lab-hint" aria-live="polite">Add .txt or .md files, a folder of them, or a public or secret GitHub gist. A file with a name already here replaces it. The Lab reads your files in this tab and sends nothing anywhere; a gist it asks GitHub for by its id.</p>
<ul id="lab-sample-prompts" class="lab-prompts" aria-label="Questions to try" hidden></ul>
<p id="lab-docs-root" class="lab-docs-root" hidden></p>
<ul id="lab-docs" class="lab-docs" aria-label="Your files"></ul>
</div>
<div class="lab-editor">
<p><label for="lab-doc-name" class="lab-label">File name</label></p>
<p><input type="text" id="lab-doc-name" autocomplete="off" spellcheck="false"></p>
<p><label for="lab-text">Its text. Blank lines separate paragraphs. Typing here with no file open starts a new one.</label></p>
<textarea id="lab-text" rows="12" autocomplete="off"></textarea>
</div>`,
)}
${stage(
  3,
  `<h3 class="lab-first">The map: every chunk, placed by meaning</h3>
<p id="lab-map-status" class="lab-note" aria-live="polite">The map appears once the embedder is loaded (step 1b) and there's text (step 2).</p>
<figure class="lab-map lab-well">
<div class="lab-map-tools" role="group" aria-label="Zoom the map"><button type="button" id="lab-zoom-in" class="lab-btn lab-btn-icon" aria-label="Zoom in" title="Zoom in">+</button><button type="button" id="lab-zoom-out" class="lab-btn lab-btn-icon" aria-label="Zoom out" title="Zoom out" disabled>−</button><button type="button" id="lab-zoom-reset" class="lab-btn" disabled>Reset view</button><span id="lab-zoom-level" class="lab-mono" aria-live="polite">1×</span></div>
<svg id="lab-map" viewBox="0 0 400 300" role="img" aria-labelledby="lab-map-caption"></svg>
<ul id="lab-map-legend" class="lab-map-legend" aria-label="Files on the map"></ul>
<figcaption id="lab-map-caption" class="lab-hint">Each dot is a chunk, numbered as in step 4. The embedder turns each chunk into <span class="lab-dims">a list of</span> numbers. The map keeps only the two directions where the chunks differ most (PCA), so it's a rough sketch: similar chunks tend to sit close. <strong>Distance on the map isn't the score.</strong> The score uses all <span class="lab-dims">of the</span> numbers, so the nearest dot isn't always the best match. The ◆ Q is your question, with dashed lines to the 3 retrieved chunks; their scores are in step 4. The contour lines show where chunks crowd, teal where they're few, through mustard, to orange where they're most. The names in capitals mark where chunks crowd, from the words they share; hover over an area to outline it and see what it holds. With more than one file, a dot's colour is its file, as in the key above and the list in step 2; hover over a file in the key to light its dots. Hover over a dot to see where it sits and light its panel in step 4; click it to go to that panel. Zoom with the buttons, the mouse wheel or a pinch, and drag to move around; Reset view shows every chunk again.</figcaption>
</figure>
<div class="lab-chunking lab-well">
<h3>How the text is cut into chunks</h3>
<p class="lab-slider"><label for="lab-size" class="lab-label">Chunk size</label> <input type="range" id="lab-size" min="10" max="200" step="10" value="120" aria-describedby="lab-slider-hint"> <output id="lab-size-out" for="lab-size">120 words</output></p>
<p class="lab-slider"><label for="lab-overlap" class="lab-label">Overlap</label> <input type="range" id="lab-overlap" min="0" max="60" step="5" value="30" aria-describedby="lab-slider-hint"> <output id="lab-overlap-out" for="lab-overlap">30 words</output></p>
<p id="lab-slider-hint" class="lab-hint" aria-live="polite">A paragraph longer than the size is cut into windows that share the overlap's words. The overlap is at most half the size.</p>
<p id="lab-chunks" class="lab-hint" aria-live="polite">No text yet.</p>
<p id="lab-embed-text" class="lab-note" aria-live="polite"></p>
</div>`,
  "lab-stage-wide",
)}
${stage(
  4,
  `<p><label for="lab-question">Your question</label></p>
<p class="lab-ask-row"><input type="text" id="lab-question"> <button type="button" id="lab-ask" class="lab-btn lab-btn-primary" disabled>Ask</button> <button type="button" id="lab-clear-question" class="lab-btn" disabled>Clear</button></p>
<p id="lab-ask-hint" class="lab-hint" aria-live="polite">Load both models first (step 1).</p>
<p id="lab-embed-status" class="lab-note" aria-live="polite"></p>
<h3>Retrieved: the 3 chunks closest in meaning to the question</h3>
<p class="lab-hint">The score is the cosine similarity of the chunk's embedding and the question's. 1 means the same meaning, 0 means unrelated. Each chunk's panel also says where the map in step 3 puts it, and hovering a panel lights its dot there.</p>
<div id="lab-panels" class="lab-panels"></div>`,
  "lab-stage-wide",
)}
<div class="lab-pair">
${stage(
  5,
  `<div class="lab-side-intro">
<p class="lab-hint">The generator (step 1a) reads the 3 chunks retrieved in step 4, an instruction to answer only from them, then your question. It runs with thinking off, a 256-token limit and greedy decoding (always the likeliest next token). The GPU writes this answer first, then step 6's.</p>
<p id="lab-stale" class="lab-hint lab-stale-note" hidden>The chunks changed since the answer with retrieval, and the panels in step 4 and the map in step 3 are for the new ones. Ask again for an answer from them. The answer in step 6 still stands: it never saw the chunks.</p>
</div>
<section class="lab-side lab-side-rag lab-well" aria-labelledby="lab-stage-5-title">
<p id="lab-rag-status" class="lab-status" aria-live="polite">Not asked yet.</p>
<p class="lab-sub">The answer</p>
<pre id="lab-answer" class="lab-out" aria-live="polite"></pre>
<div class="lab-side-meta"><p id="lab-speed" class="lab-note"></p></div>
<p class="lab-sub">The prompt it sees</p>
<pre id="lab-prompt" class="lab-out"></pre>
</section>`,
)}
${stage(6, `<div class="lab-side-intro">
<p class="lab-hint">The same model gets only your question, as you'd ask a chatbot: no chunks, no instruction. Its settings match step 5's, so the prompt is the only difference. Your text and the sliders don't change this answer.</p>
</div>
<section class="lab-side lab-side-alone lab-well" aria-labelledby="lab-stage-6-title">
<p id="lab-alone-status" class="lab-status" aria-live="polite">Not asked yet.</p>
<p class="lab-sub">The answer</p>
<pre id="lab-alone-answer" class="lab-out" aria-live="polite"></pre>
<div class="lab-side-meta"><p id="lab-alone-speed" class="lab-note"></p>
<p id="lab-alone-saved" class="lab-hint"></p></div>
<p class="lab-sub">The prompt it sees</p>
<pre id="lab-alone-prompt" class="lab-out"></pre>
</section>`)}
</div>
</div>`;
