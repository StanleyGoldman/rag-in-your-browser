// PROTOTYPE (prototype/lab-layout): three full-width layouts of the same Lab,
// switchable with ?variant=A|B|C. Each draws every fragment of src/markup.ts
// once, so lab.ts finds all its ids and runs the real stages. Throwaway.
//
// Every variant leads with the Hugging Face download (SETUP): a checklist card
// after AirOps's loading screen (Mobbin 0a9b3407). In A and B it gives way to
// the workspace once both models load, and a "Models" button brings it back.

import { F } from "../markup";

const n = (k: number | string) => `<span class="pv-n">${k}</span>`;

/** The opener every variant leads with: GPU check, then the two downloads as a checklist. */
const SETUP = `<section class="pv-setup" aria-labelledby="pv-setup-title">
<header class="pv-setup-head">
<h2 id="pv-setup-title">Get the two models</h2>
<p class="lab-hint">About 670 MB from Hugging Face, once. After that everything runs on your GPU, and nothing you paste leaves this tab.</p>
</header>
<div class="pv-gpu">${F.gpuStatus}${F.gpuHelp}</div>
<ol class="pv-checklist">
<li class="pv-item" data-model="gen">${F.generator}</li>
<li class="pv-item" data-model="emb">${F.embedder}</li>
</ol>
${F.storage}
<details class="pv-more"><summary>About the models and the download</summary>${F.desktop}${F.modelsIntro}${F.requestsTitle}${F.requests}</details>
<p class="pv-setup-done"><button type="button" class="lab-btn lab-btn-primary pv-close-setup">Back to the Lab</button></p>
</section>`;

const modelsButton = `<button type="button" class="lab-btn pv-models-btn"><span class="pv-dot"></span> Models</button>`;

/** A: Braintrust's playground (Mobbin edde1d39). Stages as three columns, the two answers in a full-width band below. */
const A = `<div class="pv pv-a">
<header class="pv-bar">${F.title}${modelsButton}</header>
${SETUP}
<div class="pv-work">
<div class="pv-cols">
<section class="pv-col"><h2>${n(1)} Your text</h2>${F.intro}${F.input}</section>
<section class="pv-col"><h2>${n(2)} Chunks</h2>${F.sliders}${F.chunks}${F.mapTitle}${F.map}</section>
<section class="pv-col"><h2>${n(3)} Ask and retrieve</h2>${F.question}${F.retrievedTitle}${F.retrieved}${F.ranked}</section>
</div>
<section class="pv-results"><h2>${n(4)} Two answers</h2>${F.answersHint}${F.stale}<div class="lab-compare">${F.ragSide}${F.aloneSide}</div></section>
</div>
</div>`;

/** B: Mistral's playground rail (63401c3b) + Google AI Studio's compare (fd90c75f). Controls on the left, the two answers fill the right, one question box under them. */
const B = `<div class="pv pv-b">
<aside class="pv-rail">
<header class="pv-rail-head">${F.title}${modelsButton}</header>
${F.intro}
<section class="pv-group"><h2>${n(1)} Your text</h2>${F.input}</section>
<section class="pv-group"><h2>${n(2)} Chunks</h2>${F.sliders}${F.chunks}</section>
<section class="pv-group"><h2>${n(3)} Retrieved</h2>${F.retrieved}${F.mapTitle}${F.map}${F.ranked}</section>
</aside>
<main class="pv-stage">
${SETUP}
<div class="pv-answers">
<header class="pv-answers-head">${F.answersTitle}${F.answersHint}${F.stale}</header>
<div class="lab-compare">${F.ragSide}${F.aloneSide}</div>
</div>
<div class="pv-askbar">${F.question}</div>
</main>
</div>`;

/** C: Navattic's numbered stage columns (33afc096). Every stage a column on one sideways strip, the download first. */
const STAGES = ["Models", "Your text", "Chunks", "Ask and retrieve", "With retrieval", "The model alone"];
const C = `<div class="pv pv-c">
<header class="pv-bar">${F.title}<nav class="pv-pills" aria-label="Stages">${STAGES.map((s, i) => `<a href="#pv-stage-${i + 1}" class="pv-pill">${n(i + 1)} ${s}</a>`).join("")}</nav></header>
<div class="pv-strip">
<section class="pv-stage-col pv-stage-models" id="pv-stage-1"><h2>${n(1)} Models</h2>${SETUP}</section>
<section class="pv-stage-col" id="pv-stage-2"><h2>${n(2)} Your text</h2>${F.intro}${F.input}</section>
<section class="pv-stage-col" id="pv-stage-3"><h2>${n(3)} Chunks</h2>${F.sliders}${F.chunks}${F.mapTitle}${F.map}</section>
<section class="pv-stage-col" id="pv-stage-4"><h2>${n(4)} Ask and retrieve</h2>${F.question}${F.retrievedTitle}${F.retrieved}${F.ranked}</section>
<section class="pv-stage-col" id="pv-stage-5"><h2>${n(5)} With retrieval</h2>${F.answersTitle}${F.answersHint}${F.stale}${F.ragSide}</section>
<section class="pv-stage-col" id="pv-stage-6"><h2>${n(6)} The model alone</h2>${F.aloneSide}</section>
</div>
</div>`;

export const VARIANTS = [
  { key: "A", name: "Stage columns, answers below", html: A },
  { key: "B", name: "Controls rail, answers fill the right", html: B },
  { key: "C", name: "Numbered stages, sideways strip", html: C },
] as const;
