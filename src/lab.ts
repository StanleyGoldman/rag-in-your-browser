// The RAG in your browser Lab: check WebGPU, load two models, downloaded from
// Hugging Face or from folders the reader picks (by default Qwen3 0.6B writes,
// all-MiniLM-L6-v2 embeds), cut the
// text into chunks, embed them and the question, retrieve the closest
// chunks by cosine, show the assembled prompt and stream the answer; then
// answer the same question again with no retrieval, side by side. Both
// models run on the one GPUDevice the Lab opens.
//
// mount(element, runtime) draws the whole UI (markup.ts) into the element and
// runs it. Everything that needs a GPU, the network or the browser's storage
// goes through `runtime` (runtime.ts): the page passes the real one
// (index.ts), the tests a fake (fake-runtime.ts). It fires the usage events
// (events.ts) for the host page as it goes.

import type { Message } from "@huggingface/transformers";
import { usage, wholeMB, type LoadSource, type Model, type Stage } from "./events";
import type { ChunkBy } from "./logic";
import { deviceDescriptor, pickAdapter } from "./gpu";
import { gaugeScale, gpuMeter, PARTS, watchBuffers } from "./gpu-memory";
import {
  aloneReusable,
  aloneSaved,
  buildAloneMessages,
  buildMessages,
  checkFolder,
  embedderSettings,
  chunkDocs,
  chunkInput,
  commonFolder,
  freeName,
  clampOverlap,
  aboutSize,
  EMBEDDER,
  EMBEDDERS,
  embedInputs,
  explainLoadError,
  folderFiles,
  folderModel,
  folderTree,
  FOLDER_TEXTS,
  GENERATORS,
  hfCommand,
  matchCurated,
  memoryNeed,
  modelBlurb,
  weightsBytes,
  type FolderTexts,
  formatBytes,
  formatPart,
  GENERATOR,
  HUB_HOST,
  hubOffer,
  joinParts,
  LOADING_MARKER,
  helpTab,
  memoryWarning,
  modelSize,
  storageSummary,
  storedState,
  type HubOffer,
  isTextFile,
  gistApiUrl,
  gistFiles,
  gistId,
  gistProblem,
  gistQuestions,
  SAMPLE_GISTS,
  sampleFolder,
  type SampleGist,
  type GistFile,
  modelPath,
  modelResource,
  mapRanks,
  pca,
  project,
  rank,
  TOP_K,

  tokensPerSecond,
  type Chunk,
  type Doc,
  type ModelSpec,
  type Picked,
  type Ranked,
} from "./logic";
import { createMap, type MapItem } from "./map";
import { createPanels, type PanelItem } from "./panels";
import { LAB_HTML } from "./markup";
import type { Embedder, Generator, LoadProgress, Runtime } from "./runtime";

const LOCAL_MODEL_PATH = "/models/";

/** Where the menus' choices are kept between visits, per model. */
const CHOICE_KEY = (kind: Model) => `rag-in-your-browser:model:${kind}`;
/** The model the reader chose last time, if the browser kept it. Storage can be off or full: then the menu starts at its first model. */
function remembered(kind: Model): string | null {
  try {
    return localStorage.getItem(CHOICE_KEY(kind));
  } catch {
    return null;
  }
}
function remember(kind: Model, id: string): void {
  try {
    localStorage.setItem(CHOICE_KEY(kind), id);
  } catch {
    // Not kept: the next visit starts at the first model.
  }
}

/** Where it is kept that the reader closed the "What this is" fold. */
const INTRO_KEY = "rag-in-your-browser:intro-closed";
/** Whether the reader closed the fold on an earlier visit. Storage can be off: then the fold starts open. */
function introClosed(): boolean {
  try {
    return localStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return false;
  }
}
function rememberIntro(closed: boolean): void {
  try {
    if (closed) localStorage.setItem(INTRO_KEY, "1");
    else localStorage.removeItem(INTRO_KEY);
  } catch {
    // Not kept: the next visit starts with the fold open.
  }
}

function el<T extends HTMLElement>(root: ParentNode, id: string): T {
  const found = root.querySelector<T>(`#${id}`);
  if (!found) throw new Error(`The Lab's markup has no #${id}`);
  return found;
}

function line(list: HTMLElement, text: string, cls?: string): HTMLLIElement {
  const li = document.createElement("li");
  li.textContent = text;
  if (cls) li.className = cls;
  list.append(li);
  return li;
}

/**
 * The WebGPU help's browser tabs: opens on `first`, then a click or the arrow
 * keys pick another. Only the picked tab is in the Tab order, as the ARIA tabs
 * pattern has it.
 */
function gpuHelpTabs(root: HTMLElement, first: string): void {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('#lab-gpu-help [role="tab"]')];
  const pick = (tab: HTMLButtonElement, focus = false) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      root.querySelector<HTMLElement>(`#${t.getAttribute("aria-controls")}`)!.hidden = !on;
    }
    if (focus) tab.focus();
  };
  for (const [i, t] of tabs.entries()) {
    t.addEventListener("click", () => pick(t));
    t.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (step === 0) return;
      e.preventDefault();
      pick(tabs[(i + step + tabs.length) % tabs.length], true);
    });
  }
  const start = tabs.find((t) => t.id === `lab-gpu-tab-${first}`);
  if (start) pick(start);
}

/** A step's status line: its text, and lab-good, lab-bad or lab-waiting. */
function setStatus(target: HTMLElement, text: string, cls = ""): void {
  target.textContent = text;
  target.className = `lab-status ${cls}`.trim();
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const seconds = (ms: number) => (ms / 1000).toFixed(1);

/** A status line that counts the seconds while a step gives no other sign of life. Each target has its own. */
function ticker(target: HTMLElement) {
  let id = 0;
  return {
    start(label: string) {
      window.clearInterval(id);
      const from = performance.now();
      const show = () => {
        target.textContent = `${label} ${((performance.now() - from) / 1000).toFixed(0)} s`;
      };
      show();
      id = window.setInterval(show, 500);
    },
    stop() {
      window.clearInterval(id);
    },
  };
}

/**
 * Draws the Lab into `root`, replacing what's in it, and runs it on `runtime`,
 * offering `samples` in stage 2's menu. Resolves once the WebGPU check is done.
 */
export async function mount(root: HTMLElement, runtime: Runtime, samples: readonly SampleGist[] = SAMPLE_GISTS): Promise<void> {
  root.classList.add("lab");
  root.classList.remove("lab-ready");
  root.innerHTML = LAB_HTML;
  // The "What this is" fold starts open; once the reader closes it, it stays closed on later visits, until they open it again.
  const intro = root.querySelector<HTMLDetailsElement>("details.lab-intro");
  if (intro) {
    if (introClosed()) intro.open = false;
    intro.addEventListener("toggle", () => rememberIntro(!intro.open));
  }
  const { store } = runtime;
  const gpuStatus = el<HTMLElement>(root, "lab-gpu-status");
  const gpuTried = el<HTMLElement>(root, "lab-gpu-tried");
  const requests = el<HTMLOListElement>(root, "lab-requests");
  const samplesWell = el<HTMLElement>(root, "lab-samples");
  const sampleChoice = el<HTMLSelectElement>(root, "lab-sample-choice");
  const sampleLoad = el<HTMLButtonElement>(root, "lab-sample-load");
  const samplePrompts = el<HTMLUListElement>(root, "lab-sample-prompts");
  const file = el<HTMLInputElement>(root, "lab-file");
  const folder = el<HTMLInputElement>(root, "lab-folder");
  const newDoc = el<HTMLButtonElement>(root, "lab-new");
  const addFiles = el<HTMLButtonElement>(root, "lab-add-files");
  const addFolder = el<HTMLButtonElement>(root, "lab-add-folder");
  const clearDocs = el<HTMLButtonElement>(root, "lab-clear");
  const gistInput = el<HTMLInputElement>(root, "lab-gist");
  const gistLoad = el<HTMLButtonElement>(root, "lab-gist-load");
  const docList = el<HTMLUListElement>(root, "lab-docs");
  const docName = el<HTMLInputElement>(root, "lab-doc-name");
  const legend = el<HTMLUListElement>(root, "lab-map-legend");
  const zoomIn = el<HTMLButtonElement>(root, "lab-zoom-in");
  const zoomOut = el<HTMLButtonElement>(root, "lab-zoom-out");
  const zoomReset = el<HTMLButtonElement>(root, "lab-zoom-reset");
  const zoomLevel = el<HTMLElement>(root, "lab-zoom-level");
  const docsRoot = el<HTMLElement>(root, "lab-docs-root");
  /** The reader's files, by name, and the one open in the editor. */
  let docs: Doc[] = [];
  let openDoc: Doc | null = null;
  /** A file's colour class (lab.css): its place in the list, 1 to 8, then round again. */
  const fileClass = (name: string) => `lab-file-${(Math.max(0, docs.findIndex((d) => d.name === name)) % 8) + 1}`;
  /** A coloured dot for a file, as in the list and the map's key. */
  const swatch = (name: string) => {
    const s = document.createElement("span");
    s.className = `lab-swatch ${fileClass(name)}`;
    s.setAttribute("aria-hidden", "true");
    return s;
  };
  const fileStatus = el<HTMLElement>(root, "lab-file-status");
  /**
   * Stage 2's hint: `lead`, then the questions to try, a numbered row each
   * with an Ask button (#lab-sample-prompts, hidden when there are none). The
   * questions come from a gist's description (gistQuestions).
   */
  function showSamplePrompts(lead: string, questions: readonly string[]) {
    fileStatus.textContent = lead;
    samplePrompts.replaceChildren(
      ...questions.map((q, k) => {
        const li = document.createElement("li");
        const n = document.createElement("span");
        n.className = "lab-prompt-n";
        n.textContent = String(k + 1);
        const said = document.createElement("span");
        said.className = "lab-prompt-text";
        said.textContent = q;
        const go = document.createElement("button");
        go.type = "button";
        go.className = "lab-btn lab-prompt-ask";
        go.textContent = "Ask";
        go.setAttribute("aria-label", `Ask "${q}"`);
        go.addEventListener("click", () => askSample(q));
        li.append(n, said, go);
        return li;
      }),
    );
    samplePrompts.hidden = questions.length === 0;
  }
  /**
   * A sample question's Ask: puts it in step 4's question and asks it, then shows the map in step 3,
   * so the question's ◆ is seen landing. Until both models are in, it only fills the question.
   */
  function askSample(q: string) {
    question.value = q;
    ready();
    if (ask.disabled) {
      goToStage(4);
      return question.focus({ preventScroll: true });
    }
    ask.click();
    // A frame later: the Ask handler's own changes cancel a smooth scroll begun before them. The stage
    // scrolls to its map at once, then the strip glides to the stage; a smooth scroll inside the stage
    // would cancel the strip's in Chrome.
    requestAnimationFrame(() => {
      const stage = root.querySelector<HTMLElement>("#lab-stage-3");
      const figure = stage?.querySelector("figure");
      if (stage && figure) stage.scrollBy?.({ top: figure.getBoundingClientRect().top - stage.getBoundingClientRect().top - 12 });
      goToStage(3);
    });
  }
  /** Stage 2's hint with no questions after it. */
  const setFileStatus = (lead: string) => showSamplePrompts(lead, []);
  const text = el<HTMLTextAreaElement>(root, "lab-text");
  const chunksLine = el<HTMLElement>(root, "lab-chunks");
  const question = el<HTMLInputElement>(root, "lab-question");
  const ask = el<HTMLButtonElement>(root, "lab-ask");
  const clearQuestion = el<HTMLButtonElement>(root, "lab-clear-question");
  const askHint = el<HTMLElement>(root, "lab-ask-hint");
  const embedStatus = el<HTMLElement>(root, "lab-embed-status");
  const panelsBox = el<HTMLElement>(root, "lab-panels");
  const prompt = el<HTMLElement>(root, "lab-prompt");
  const answer = el<HTMLElement>(root, "lab-answer");
  const speed = el<HTMLElement>(root, "lab-speed");
  const size = el<HTMLInputElement>(root, "lab-size");
  const overlap = el<HTMLInputElement>(root, "lab-overlap");
  const sizeOut = el<HTMLOutputElement>(root, "lab-size-out");
  const overlapOut = el<HTMLOutputElement>(root, "lab-overlap-out");
  const sliderHint = el<HTMLElement>(root, "lab-slider-hint");
  const cuts = [el<HTMLInputElement>(root, "lab-cut-paragraph"), el<HTMLInputElement>(root, "lab-cut-heading")];
  const cutHint = el<HTMLElement>(root, "lab-cut-hint");
  const topk = el<HTMLInputElement>(root, "lab-topk");
  const topkOut = el<HTMLOutputElement>(root, "lab-topk-out");
  const embedText = el<HTMLElement>(root, "lab-embed-text");
  const mapStatus = el<HTMLElement>(root, "lab-map-status");
  const map = el<HTMLElement>(root, "lab-map") as unknown as SVGSVGElement;
  const stale = el<HTMLElement>(root, "lab-stale");
  const ragStatus = el<HTMLElement>(root, "lab-rag-status");
  const aloneStatus = el<HTMLElement>(root, "lab-alone-status");
  const alonePrompt = el<HTMLElement>(root, "lab-alone-prompt");
  const aloneAnswer = el<HTMLElement>(root, "lab-alone-answer");
  const aloneSpeed = el<HTMLElement>(root, "lab-alone-speed");
  const aloneSavedLine = el<HTMLElement>(root, "lab-alone-saved");

  root.classList.add("lab-running");

  // ---- the strip: a pill scrolls it to its stage, without touching the page's URL ----
  const strip = root.querySelector<HTMLElement>(".lab-strip")!;
  /** Scrolls the strip sideways so stage `k` starts at its left edge. The strip is the stages' offsetParent (lab.css). */
  const showStage = (k: number) => {
    const target = root.querySelector<HTMLElement>(`#lab-stage-${k}`);
    const first = root.querySelector<HTMLElement>("#lab-stage-1");
    if (target && first) strip.scrollTo({ left: target.offsetLeft - first.offsetLeft, behavior: "smooth" });
  };
  // The pills up to the stage you're on are lit (green, lab.css), so the chain fills as you go: the stage is the one clicked, or, as the strip scrolls, the one that shows most. Only its own pill is the current step.
  const pills = [...root.querySelectorAll<HTMLAnchorElement>("a.lab-pill")];
  const lightPill = (k: number) => {
    for (const p of pills) {
      const n = Number(p.dataset.stage);
      p.classList.toggle("lab-pill-on", n <= k);
      if (n === k) p.setAttribute("aria-current", "step");
      else p.removeAttribute("aria-current");
    }
  };
  /** The stage that shows most in the strip; the first of any that show as much. At the strip's far right it's the last stage: there's nowhere further to go. */
  const mostShown = () => {
    if (strip.scrollWidth > strip.clientWidth + 1 && strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 2) return pills.length;
    const box = strip.getBoundingClientRect();
    let best = 1;
    let bestShown = -1;
    for (let k = 1; k <= pills.length; k++) {
      const r = root.querySelector<HTMLElement>(`#lab-stage-${k}`)?.getBoundingClientRect();
      if (!r || r.width === 0) continue;
      const shown = Math.max(0, Math.min(r.right, box.right) - Math.max(r.left, box.left)) / r.width;
      if (shown > bestShown + 0.01) [best, bestShown] = [k, shown];
    }
    return best;
  };
  /** While a click's smooth scroll runs, the clicked pill stays lit rather than each stage the strip passes. */
  let clicked = 0;
  let clickTimer = 0;
  strip.addEventListener(
    "scroll",
    () => {
      if (clicked) {
        window.clearTimeout(clickTimer);
        clickTimer = window.setTimeout(() => (clicked = 0), 150);
        return;
      }
      lightPill(mostShown());
    },
    { passive: true },
  );
  lightPill(1);
  root.querySelector(".lab-pills")!.addEventListener("click", (e) => {
    const pill = (e.target as Element).closest<HTMLAnchorElement>("a.lab-pill");
    if (!pill) return;
    e.preventDefault();
    goToStage(Number(pill.dataset.stage));
  });
  /** Glides the strip to stage `k` and lights its pill, as a click on the pill does. */
  function goToStage(k: number) {
    clicked = k;
    lightPill(clicked);
    window.clearTimeout(clickTimer);
    clickTimer = window.setTimeout(() => (clicked = 0), 900);
    showStage(clicked);
  }

  // ---- WebGPU, or stop ----
  const picked = await pickAdapter(runtime.gpu);
  for (const t of picked.tried) line(gpuTried, t);
  if (!picked.ok) {
    usage("gpu", { ready: false, f16: false });
    gpuStatus.textContent =
      picked.reason === "no-webgpu"
        ? "This browser has no WebGPU, so the Lab can't run here. Try a current Chrome or Edge on a desktop, or see How to turn WebGPU on below."
        : picked.reason === "no-adapter"
          ? "This browser has WebGPU, but it gave the Lab no GPU to use. The GPU is turned off or blocklisted, which is usual on Linux. See How to turn WebGPU on below."
          : "This browser has WebGPU, but no GPU it offers can run the generator. The generator needs a real GPU with the shader-f16 feature, which many phones and older GPUs lack. In Chrome on Linux, turning Vulkan on can fix this. See How to turn WebGPU on below.";
    (root.querySelector("#lab-gpu-help") as HTMLDetailsElement | null)?.setAttribute("open", "");
    gpuHelpTabs(root, helpTab(runtime.userAgent));
    gpuStatus.classList.add("lab-bad");
    root.classList.add("lab-stopped");
    for (const s of root.querySelectorAll(".lab-step .lab-status")) if (s !== gpuStatus) s.textContent = "";
    askHint.textContent = "";
    return;
  }
  let device: unknown;
  try {
    device = await picked.adapter.requestDevice!(deviceDescriptor(picked.adapter));
  } catch (err) {
    // The adapter has shader-f16 (pickAdapter takes no other), but its device didn't open.
    usage("gpu", { ready: false, f16: true });
    usage("error", { stage: "gpu" });
    gpuStatus.textContent = `The GPU wouldn't open: ${message(err)}`;
    gpuStatus.classList.add("lab-bad");
    root.classList.add("lab-stopped");
    return;
  }
  usage("gpu", { ready: true, f16: true });
  gpuStatus.textContent = `WebGPU is ready, on the ${picked.preference} GPU.`;
  gpuStatus.classList.add("lab-good");
  // WebGPU works, so the help on turning it on has nothing left to say.
  root.querySelector("#lab-gpu-help")?.remove();

  /** Each loaded model's files, by folder name: Transformers.js asks for /models/<folder>/<file>. */
  const folders = new Map<string, Map<string, Blob>>();

  // ---- the runtime: WASM from beside this script, models from the loaded files only ----
  // build.mjs copies ONNX Runtime's pair into ort/ beside lab.js, the factory as .js since nginx has no type for .mjs.
  // Without wasmPaths, Transformers.js loads them from cdn.jsdelivr.net.
  runtime.configure({
    wasmPaths: {
      wasm: new URL("./ort/ort-wasm-simd-threaded.asyncify.wasm", import.meta.url).href,
      mjs: new URL("./ort/ort-wasm-simd-threaded.asyncify.js", import.meta.url).href,
    },
    useWasmCache: false, // it would turn the factory into a blob: URL
    allowRemoteModels: false,
    allowLocalModels: true,
    useBrowserCache: false,
    localModelPath: LOCAL_MODEL_PATH,
    fetch: async (input, init) => {
      const url = typeof input === "string" ? input : input.href;
      for (const [name, files] of folders) {
        const path = modelPath(url, LOCAL_MODEL_PATH, name);
        if (path === null) continue;
        const f = files.get(path);
        if (!f) {
          line(requests, `${url} → 404, not in the folder`, "lab-miss");
          return new Response(null, { status: 404, statusText: "Not in the picked folder" });
        }
        line(requests, `${url} → ${name}/${path}, ${formatBytes(f.size)}`, "lab-hit");
        return new Response(f, { headers: { "content-length": String(f.size) } });
      }
      line(requests, `${url} → not a model file; passed to the network`, "lab-net");
      return runtime.fetch(input, init);
    },
  });

  // What the models load past the fetch hook (ORT's .wasm and its factory, Hub downloads) is a network request; list those too.
  // The page's fonts, gists and the hosting page's own files are not the models', so they stay out.
  const ortDir = new URL("./ort/", import.meta.url).href;
  runtime.watchResources((url, bytes) => {
    if (modelResource(url, ortDir, LOCAL_MODEL_PATH)) line(requests, `${url} → network, ${formatBytes(bytes)}`, "lab-net");
  });

  let generator: Generator | null = null;
  let embedder: Embedder | null = null;
  /** The embedder in use: its labels go before every text it embeds. */
  let embedderSpec: ModelSpec = EMBEDDER;
  /** The generator in use, if one is loaded: the gauge marks what it needs. */
  let generatorSpec: ModelSpec | null = null;
  /** The model each step's menu has chosen: what Download fetches, and what the hints count. */
  const chosen: Record<Model, ModelSpec> = { generator: GENERATOR, embedder: EMBEDDER };
  /** Each step's role and number, for messages. */
  const STEPS: Record<Model, { role: string; step: string }> = { generator: GENERATOR, embedder: EMBEDDER };
  const loading = new Set<Model>();
  /**
   * Loads take turns on the GPU: a model pressed while the other loads waits
   * for it. Two at once would hold both models' weights in ONNX Runtime's
   * WebAssembly memory together, and the gauge couldn't tell their buffers apart.
   */
  let gpuTurn: Promise<void> = Promise.resolve();
  /** The model whose load has the GPU now, if any: the gauge counts new buffers under it. */
  let onGpu: Model | null = null;
  /** The last model to join the line for the GPU, until its load ends: the next one waits for it. */
  let lastInLine: Model | null = null;
  /** The models downloading now: Ask waits for them, since each loads when its download ends. */
  const downloads = new Set<Model>();
  let busy = false;
  /** The last question asked and its embedding: the Q on the map, and what the lists in step 4 rank against. */
  let lastQuestion: { text: string; vector: Float32Array } | null = null;
  /** Stage 1's checklist: each model's item, ticked while the model is loaded. */
  const checklist = [
    [el<HTMLElement>(root, "lab-gen-status").closest(".lab-item"), "generator", () => generator],
    [el<HTMLElement>(root, "lab-emb-status").closest(".lab-item"), "embedder", () => embedder],
  ] as const;

  const SLIDERS_WAIT = "The sliders wait while the model writes its answers: they would re-embed the chunks on the GPU it's using.";
  /** Each step's controls, brought in line with what's loading, downloading or answering. */
  const syncs: (() => void)[] = [];
  const named = (k: Model) => `${STEPS[k].role} (step ${STEPS[k].step})`;
  const ready = () => {
    const wait = [...loading].map(named);
    const missing = (["embedder", "generator"] as const).filter((k) => (k === "generator" ? !generator : !embedder) && !loading.has(k));
    const why =
      wait.length > 0
        ? `Loading ${wait.join(" and ")}.`
        : downloads.size > 0 && !busy
          ? `Downloading ${[...downloads].map(named).join(" and ")}: Ask waits until it's loaded.`
        : missing.length > 0
          ? `Load ${missing.map(named).join(" and ")} first.`
          : busy
            ? "Answering: Ask waits until both answers are written."
            : !docs.some((d) => d.text.trim() !== "")
              ? "Add a file with some text to ask about (step 2)."
              : question.value.trim() === ""
                ? "Type a question."
                : "";
    ask.disabled = why !== "";
    // Clear waits for the answers, since the Q on the map and the lists belong to the question being answered.
    clearQuestion.disabled = busy || (question.value === "" && lastQuestion === null);
    for (const [item, kind, model] of checklist) item?.classList.toggle("lab-item-done", model() !== null && !loading.has(kind));
    const both = generator !== null && embedder !== null && loading.size === 0;
    root.classList.toggle("lab-ready", both);
    for (const sync of syncs) sync();
    askHint.textContent = why;
    // Re-chunking mid-answer would re-embed on the GPU the generator is using.
    size.disabled = overlap.disabled = busy;
    for (const c of cuts) c.disabled = busy;
    // The answer being written uses the chunks it retrieved: the count waits for it too.
    topk.disabled = busy;
    if (busy) sliderHint.textContent = SLIDERS_WAIT;
    else if (sliderHint.textContent === SLIDERS_WAIT) updateSliders("overlap");
  };

  // ---- stage 1's gauge: the GPU memory the Lab is using (gpu-memory.ts) ----
  const memBox = el<HTMLElement>(root, "lab-mem");
  let memTimer = 0;
  /** Redraws the gauge: a bar per part, side by side, on a scale with room past what the generator needs. */
  const showMemory = () => {
    memTimer = 0;
    const total = meter.total();
    const spec = generatorSpec ?? chosen.generator;
    const need = memoryNeed(spec) * 1e9;
    const scale = gaugeScale(total, need);
    const at = (bytes: number) => ((bytes / scale) * 1000).toFixed(1);
    let x = 0;
    for (const p of PARTS) {
      const rect = memBox.querySelector(`rect.lab-mem-${p}`)!;
      rect.setAttribute("x", at(x));
      rect.setAttribute("width", at(meter.bytes[p]));
      x += meter.bytes[p];
      el<HTMLElement>(root, `lab-mem-row-${p}`).lastElementChild!.textContent = formatBytes(meter.bytes[p]);
    }
    el<HTMLElement>(root, "lab-mem-total").textContent = formatBytes(total);
    el<HTMLElement>(root, "lab-mem-max").textContent = formatBytes(Math.round(scale));
    el<HTMLElement>(root, "lab-mem-peak").textContent = formatBytes(meter.peak);
  };
  // Loading makes thousands of buffers: the gauge redraws at most every 100 ms.
  const meter = gpuMeter(
    () => onGpu,
    () => {
      if (!memTimer) memTimer = window.setTimeout(showMemory, 100);
    },
  );
  if (watchBuffers(device, meter)) {
    memBox.hidden = false;
    showMemory();
  }

  /** Stage 1's words that depend on the chosen models: the memory warning, the download in all, and the memory the generator needs. */
  const showChosen = () => {
    if (!memBox.hidden) showMemory();
    el<HTMLElement>(root, "lab-memory-warning").textContent = memoryWarning(runtime.deviceMemory, chosen.generator) ?? "";
    for (const t of root.querySelectorAll(".lab-total")) t.textContent = aboutSize(modelSize(chosen.generator) + modelSize(chosen.embedder));
  };

  const storage = el<HTMLElement>(root, "lab-storage");
  const showStorage = async () => {
    try {
      storage.textContent = storageSummary(await runtime.storageEstimate());
    } catch {
      storage.textContent = storageSummary({});
    }
  };
  void showStorage();

  /**
   * Step 1a or 1b: choose a model from the menu and download it from Hugging
   * Face into this browser's storage (store.ts), each model in its own
   * folder, and load it from there; or load any model folder the reader
   * picks. Both end in the same load: env.fetch answers from the files.
   */
  function modelStep<P>(
    kind: Model,
    list: readonly ModelSpec[],
    id: string,
    load: (name: string, spec: ModelSpec, onProgress: (p: LoadProgress) => void) => Promise<P>,
    done: (p: P | null, spec: ModelSpec | null) => Promise<void>,
  ) {
    const input = el<HTMLInputElement>(root, `lab-${id}-folder`);
    const check = el<HTMLUListElement>(root, `lab-${id}-check`);
    const status = el<HTMLElement>(root, `lab-${id}-status`);
    const progress = el<HTMLProgressElement>(root, `lab-${id}-progress`);
    const select = el<HTMLSelectElement>(root, `lab-${id}-choice`);
    const dl = el<HTMLButtonElement>(root, `lab-${id}-download`);
    const cancel = el<HTMLButtonElement>(root, `lab-${id}-cancel`);
    const remove = el<HTMLButtonElement>(root, `lab-${id}-remove`);
    const hubStatus = el<HTMLElement>(root, `lab-${id}-hub-status`);
    const hubProgress = el<HTMLProgressElement>(root, `lab-${id}-hub-progress`);
    const tick = ticker(status);
    const canStore = store.available();
    /** The other step's listed models: a folder holding one of them was picked in the wrong step. */
    const others = list === GENERATORS ? EMBEDDERS : GENERATORS;
    let loadedName = "";
    /** The listed model in use when it came from this browser's storage, else null. */
    let loadedFromStore: ModelSpec | null = null;
    let offer: HubOffer = hubOffer({ kind: "none" }, chosen[kind]);
    let downloading: AbortController | null = null;
    /** Whether the model in use came from a download made on this page, rather than one stored on an earlier visit. */
    let downloadedNow = false;
    /** How many of the chosen model's bytes are stored, for the download events. */
    let have = 0;
    /** Bumped on each new choice, so a slow storage read for an earlier one doesn't overwrite the buttons. */
    let generation = 0;
    /** True until the chosen model's storage is read: the button doesn't yet know whether to offer Download or Load. */
    let checking = true;

    const sync = () => {
      const isLoading = loading.has(kind);
      // While the Lab answers, a load or a removal would pull a model out from under the run (ONNX Runtime fails, or the tab hangs).
      input.disabled = isLoading || downloading !== null || busy;
      select.disabled = downloading !== null || isLoading || busy;
      dl.hidden = downloading !== null;
      cancel.hidden = downloading === null;
      dl.disabled = !canStore || checking || isLoading || busy || (offer.action === "load" && loadedFromStore === chosen[kind]);
      remove.hidden = offer.remove === null || downloading !== null;
      remove.disabled = isLoading || busy;
      remove.textContent = offer.remove ?? "";
      dl.textContent = offer.label;
    };
    syncs.push(sync);

    const refreshHub = async (said?: string) => {
      if (!canStore) {
        setStatus(hubStatus, "This browser can't store the download (it has no writable private storage for sites). Pick the model's folder below instead.", "lab-waiting");
        sync();
        return;
      }
      const spec = chosen[kind];
      const mine = ++generation;
      const stored = storedState(spec, joinParts(await store.list(spec)).sizes);
      if (mine !== generation) return;
      checking = false;
      offer = hubOffer(stored, spec);
      have = stored.kind === "partial" ? stored.have : stored.kind === "complete" ? stored.total : 0;
      if (said !== undefined) setStatus(hubStatus, said, hubStatus.className.includes("lab-bad") ? "lab-bad" : "");
      // Loaded from storage: the load's own line says so, and this one would repeat it.
      else if (loadedFromStore === spec && stored.kind === "complete") setStatus(hubStatus, "");
      // Nothing stored: the panel already says nothing downloads until a button is pressed.
      else setStatus(hubStatus, offer.note ?? (stored.kind === "none" ? "" : "Downloaded earlier, ready to load without the network."), offer.note && stored.kind === "complete" ? "lab-bad" : "");
      sync();
      void showStorage();
    };

    /** Shows the chosen model's size, hf command and folder, and what's stored of it. */
    const choose = (spec: ModelSpec) => {
      chosen[kind] = spec;
      select.value = spec.id;
      el<HTMLElement>(root, `lab-${id}-about`).textContent = modelBlurb(spec);
      el<HTMLElement>(root, `lab-${id}-folder-name`).textContent = `${spec.name} (${formatBytes(modelSize(spec))})`;
      el<HTMLElement>(root, `lab-${id}-hf`).textContent = hfCommand(spec);
      el<HTMLElement>(root, `lab-${id}-tree`).textContent = folderTree(spec);
      offer = hubOffer({ kind: "none" }, spec);
      checking = canStore;
      showChosen();
      sync();
      return refreshHub();
    };

    /** The load both sources share: the files go to env.fetch under the model's name, then Transformers.js loads them onto the Lab's device. */
    async function loadFiles(spec: ModelSpec, name: string, files: Map<string, Blob>, from: string, source: LoadSource): Promise<boolean> {
      if (loadedName && loadedName !== name) folders.delete(loadedName);
      folders.set(name, files);
      loadedName = name;
      loading.add(kind);
      ready();
      status.className = "lab-status";
      progress.hidden = false;
      progress.value = 0;
      const weights = weightsBytes(spec);
      const before = gpuTurn;
      let release = () => {};
      gpuTurn = new Promise<void>((r) => (release = r));
      const ahead = lastInLine;
      lastInLine = kind;
      if (ahead) status.textContent = `Waiting for ${named(ahead)} to finish loading…`;
      let started = performance.now();
      try {
        await before;
        onGpu = kind;
        status.textContent = `Reading ${spec.name}'s weights from ${from}: 0 of ${formatBytes(weights)}…`;
        // The load's time, not the wait's.
        started = performance.now();
        await done(null, null);
        const pipeline = await load(name, spec, (p) => {
          if (!p.file?.includes(".onnx")) return;
          if (p.status === "progress" && p.total) {
            progress.max = p.total;
            progress.value = p.loaded ?? 0;
            status.textContent = `Reading ${spec.name}'s weights from ${from}: ${formatBytes(p.loaded ?? 0)} of ${formatBytes(p.total)}…`;
          } else if (p.status === "done") {
            // No more progress events until the pipeline is ready: ORT builds the session on the GPU.
            progress.removeAttribute("value");
            tick.start("Setting the model up on your GPU…");
          }
        });
        tick.stop();
        await done(pipeline, spec);
        const ms = performance.now() - started;
        usage("model-load", { model: kind, choice: spec.id, source, ms: Math.round(ms) });
        status.textContent = `Loaded ${spec.name} from ${from} in ${seconds(ms)} s.`;
        status.className = "lab-status lab-good";
        return true;
      } catch (err) {
        tick.stop();
        usage("error", { stage: "load" });
        status.textContent = `Couldn't load ${spec.name} as ${spec.role}: ${explainLoadError(message(err), spec)}`;
        status.className = "lab-status lab-bad";
        console.error(err);
        return false;
      } finally {
        if (onGpu === kind) onGpu = null;
        if (lastInLine === kind) lastInLine = null;
        release();
        progress.hidden = true;
        loading.delete(kind);
        ready();
      }
    }

    /** The few small files folderModel reads, by their text. */
    async function readTexts(files: Map<string, File>): Promise<FolderTexts> {
      const out: FolderTexts = {};
      for (const [key, path] of Object.entries(FOLDER_TEXTS) as [keyof FolderTexts, string][]) {
        const f = files.get(path);
        if (f && f.size < 5_000_000) out[key] = await f.text();
      }
      return out;
    }

    input.addEventListener("change", async () => {
      const list = Array.from(input.files ?? []).map((f): Picked<File> => ({ path: f.webkitRelativePath || f.name, file: f }));
      const got = folderFiles(list);
      if (!got) return;
      const texts = await readTexts(got.files);
      const found = folderModel(chosen[kind], got.folder, got.files, texts);
      // Not a model folder: say what was picked instead, against the chosen model's files.
      const result = checkFolder(found.spec ?? chosen[kind], got.folder, got.files, matchCurated(got.files, others) ?? undefined);
      check.replaceChildren();
      line(check, `"${got.folder}": ${got.files.size} files.`);
      for (const c of result.checks) {
        line(check, c.size === null ? `${c.path}: missing (${c.what})` : `${c.path}: ${formatBytes(c.size)} (${c.what})`, c.size === null ? "lab-miss" : "lab-hit");
      }
      if (!found.spec) {
        status.textContent = found.problem ?? result.hint ?? "The folder is missing files the model needs.";
        status.className = "lab-status lab-bad";
        return;
      }
      for (const s of embedderSettings(found.spec, texts)) line(check, s);
      loadedFromStore = null;
      const from = found.spec.id === "other" ? "your disk" : `your disk ("${got.folder}")`;
      await loadFiles(found.spec, got.folder, got.files, from, "folder");
      void refreshHub();
    });

    async function loadStored() {
      const spec = chosen[kind];
      try {
        // Left behind if the tab dies mid-load (often for memory): the next visit says so.
        await store.setMarker(spec, LOADING_MARKER, "");
        const files = await store.files(spec);
        const ok = await loadFiles(spec, spec.folder, files, downloadedNow ? "the download, now in this browser's storage" : "this browser's storage", downloadedNow ? "download" : "storage");
        loadedFromStore = ok ? spec : null;
        await store.setMarker(spec, LOADING_MARKER, null);
      } catch (err) {
        // loadFiles counts its own failures; this is the storage failing before or after it.
        usage("error", { stage: "load" });
        setStatus(hubStatus, `Couldn't read the stored model: ${message(err)}`, "lab-bad");
        console.error(err);
      }
      await refreshHub();
    }

    select.addEventListener("change", () => {
      const spec = list.find((s) => s.id === select.value) ?? list[0];
      remember(kind, spec.id);
      setStatus(hubStatus, "");
      void choose(spec);
    });

    dl.addEventListener("click", async () => {
      const spec = chosen[kind];
      if (offer.action === "load") {
        downloadedNow = false;
        return loadStored();
      }
      downloading = new AbortController();
      downloads.add(kind);
      sync();
      ready();
      hubProgress.hidden = false;
      hubProgress.removeAttribute("value");
      setStatus(hubStatus, `Asking ${HUB_HOST} for ${spec.name}…`);
      usage("download-start", { model: kind, choice: spec.id, mb: wholeMB(have) });
      const started = performance.now();
      let ok = false;
      try {
        await store.download(spec, downloading.signal, (p) => {
          hubProgress.max = p.total;
          hubProgress.value = p.done;
          have = p.done;
          const rate = p.bytesPerSecond > 0 ? `, ${formatBytes(p.bytesPerSecond)}/s` : "";
          setStatus(hubStatus, `Downloading ${p.path} from ${p.host}: ${formatPart(p.done, p.total)}, ${formatBytes(p.total - p.done)} left${rate}.`);
        });
        ok = true;
        downloadedNow = true;
        usage("download-done", { model: kind, choice: spec.id, mb: wholeMB(modelSize(spec)) });
        setStatus(hubStatus, `Downloaded ${formatBytes(modelSize(spec))} in ${seconds(performance.now() - started)} s. Loading it…`, "lab-good");
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        if (name === "AbortError") usage("download-cancel", { model: kind, choice: spec.id, mb: wholeMB(have) });
        else usage("error", { stage: "download" });
        const kept = "The finished parts are kept: Resume continues from where it stopped, or Remove frees them.";
        setStatus(
          hubStatus,
          name === "AbortError"
            ? `Download cancelled. ${kept}`
            : name === "QuotaExceededError"
              ? `The browser has no more room for this site's storage. Free some space, remove a model you don't use, or pick the model's folder below. ${kept}`
              : `The download stopped: ${message(err)}. ${kept}`,
          "lab-bad",
        );
        if (name !== "AbortError") console.error(err);
      } finally {
        downloading = null;
        downloads.delete(kind);
        hubProgress.hidden = true;
        ready();
      }
      await refreshHub(hubStatus.textContent ?? undefined);
      if (ok) await loadStored();
    });

    cancel.addEventListener("click", () => downloading?.abort());

    remove.addEventListener("click", async () => {
      const spec = chosen[kind];
      remove.disabled = true;
      try {
        await store.remove(spec);
        usage("model-remove", { model: kind, choice: spec.id });
        const inUse = loadedFromStore === spec ? " The model already loaded stays in use until you load another or reload the page." : "";
        if (loadedFromStore === spec) loadedFromStore = null;
        await refreshHub(`Removed: this browser no longer stores ${spec.name}.${inUse}`);
      } catch (err) {
        setStatus(hubStatus, `Couldn't remove it: ${message(err)}`, "lab-bad");
        sync();
      }
    });

    input.disabled = false;
    void choose(list.find((s) => s.id === remembered(kind)) ?? list[0]);
  }

  modelStep(
    "generator",
    GENERATORS,
    "gen",
    (name, spec, onProgress) => runtime.loadGenerator(name, spec, device, onProgress),
    async (p, spec) => {
      await generator?.dispose();
      generator = p;
      generatorSpec = spec;
      if (!memBox.hidden) showMemory();
      // A different model would answer differently.
      aloneLast = null;
    },
  );
  modelStep(
    "embedder",
    EMBEDDERS,
    "emb",
    (name, spec, onProgress) => runtime.loadEmbedder(name, spec, device, onProgress),
    async (p, spec) => {
      await embedder?.dispose();
      embedder = p;
      if (spec) embedderSpec = spec;
      // New weights, new vectors, maybe of another length: the old embeddings and question don't apply.
      embedding = null;
      lastQuestion = null;
      if (p) scheduleMap(0);
      else clearMap("Waiting for the embedder (step 1a) to load…");
    },
  );

  // ---- the text: chunked as it changes, embedded and mapped as soon as the embedder is loaded ----
  let chunks: Chunk[] = [];
  /** The embedding run for the current chunks, shared by the map and Ask; null until one starts. */
  let embedding: { cs: Chunk[]; done: Promise<Float32Array[] | null> } | null = null;
  /** The last question asked, kept so a change to the chunks can re-rank against it. */
  /** The embedder runs one call at a time: the map's run and Ask's question take turns. */
  let embedQueue: Promise<unknown> = Promise.resolve();
  let mapTimer = 0;
  const cutBy = (): ChunkBy => (cuts[1].checked ? "heading" : "paragraph");
  const options = () => ({ size: Number(size.value), overlap: Number(overlap.value), by: cutBy() });
  /** How many of the ranked chunks go into the prompt: stage 4's slider. */
  const topK = () => Number(topk.value);
  /** The chunk count the last answer was written from, so moving the slider marks it stale. */
  let askedTopK = TOP_K;

  const describeChunks = () => {
    const paragraphs = new Set(chunks.map((c) => `${c.source}\n${c.paragraph}`)).size;
    const files = new Set(chunks.map((c) => c.source)).size;
    chunksLine.textContent =
      chunks.length === 0
        ? "No text yet."
        : `${chunks.length} chunk${chunks.length === 1 ? "" : "s"} from ${paragraphs} paragraph${paragraphs === 1 ? "" : "s"} in ${files} file${files === 1 ? "" : "s"}.` +
          (chunks.length > paragraphs ? "" : " Every paragraph fits in one chunk. Lower the chunk size to cut them.");
  };

  const rechunk = () => {
    chunks = chunkDocs(docs, options());
    embedding = null;
    describeChunks();
    ready();
  };

  /** Embeds `cs` in batches, in turn with other embedder calls; null if the chunks change first (that run is dropped). */
  async function embedChunks(cs: Chunk[]): Promise<Float32Array[] | null> {
    const started = performance.now();
    const out: Float32Array[] = [];
    for (let i = 0; i < cs.length; i += 16) {
      if (chunks !== cs || !embedder) return null;
      embedText.textContent = `Embedding the text: ${i} of ${cs.length} chunks…`;
      const vs = await embed(embedInputs(embedderSpec, cs.slice(i, i + 16).map(chunkInput), "passage"));
      out.push(...vs);
    }
    const ms = performance.now() - started;
    embedText.textContent = `Embedded ${cs.length} chunk${cs.length === 1 ? "" : "s"} in ${seconds(ms)} s (${(cs.length / (ms / 1000)).toFixed(0)} a second). The map is above.`;
    return out;
  }

  /** The current chunks' embeddings: the run already going for them, or a new one. */
  function embeddings(): { cs: Chunk[]; done: Promise<Float32Array[] | null> } {
    if (embedding?.cs !== chunks) {
      const cs = chunks;
      // A failed run isn't kept, so the next Ask or slider tries again. Counted here, once, though the map and Ask may both wait on it.
      const done = embedChunks(cs).catch((err: unknown) => {
        usage("error", { stage: "embed" });
        if (embedding?.cs === cs) embedding = null;
        throw err;
      });
      embedding = { cs, done };
    }
    return embedding;
  }

  /** Embed and map the current chunks after `delay` ms, and re-rank them against the last question. */
  function scheduleMap(delay: number) {
    window.clearTimeout(mapTimer);
    if (chunks.length === 0) {
      embedText.textContent = "";
      clearMap("The map appears once there's text (step 2).");
      return;
    }
    if (!embedder) {
      embedText.textContent = `Load the embedder (step 1a) to embed these ${chunks.length} chunks and map them.`;
      clearMap("The map appears once the embedder is loaded (step 1a).");
      return;
    }
    mapTimer = window.setTimeout(() => void refresh(), delay);
  }

  /** Embeds the chunks if needed, then redraws the map and, after a question, the lists. */
  async function refresh() {
    const { cs, done } = embeddings();
    mapStatus.textContent = `Waiting for the ${cs.length} chunks' embeddings (step 3)…`;
    let vectors: Float32Array[] | null;
    try {
      vectors = await done;
    } catch (err) {
      embedText.textContent = `Couldn't embed the text: ${message(err)}`;
      return;
    }
    if (!vectors || chunks !== cs) return; // a newer run took over
    const all = lastQuestion ? rank(cs, vectors, lastQuestion.vector) : null;
    if (all) {
      if (answer.textContent !== "" && stale.hidden && (askedWith !== cs || askedTopK !== topK())) markStale(true);
    }
    drawMap(cs, vectors, all, lastQuestion?.vector ?? null);
  }

  const markStale = (on: boolean) => {
    stale.hidden = !on;
    if (on) setStatus(ragStatus, "Stale. Ask again.", "lab-waiting");
    prompt.classList.toggle("lab-stale", on);
    answer.classList.toggle("lab-stale", on);
  };

  // ---- the map (map.ts: PCA of the chunks' embeddings, drawn with D3) and stage 4's chunk panels (panels.ts) ----
  // Hovering a dot lights its panel, and a panel its dot. Clicking a dot pins it and its panel (pinChunk).
  /** Room left between a panel scrolled into view and its stage's sticky heading. */
  const PANEL_ROOM = 12;
  /** Above this many chunks only the retrieved ones get numbers; the rest have theirs in the tooltip. */
  const LABEL_ALL = 40;
  const percent = (f: number) => `${Math.round(f * 100)}%`;
  /** Each chunk's file colour, while the map shows more than one file: a hovered dot lights its file in the key. */
  let fileOfChunk = new Map<number, string>();
  const lightKey = (cls: string | null) => {
    for (const li of legend.children) li.classList.toggle("lab-key-lit", cls !== null && li.querySelector(`.lab-swatch.${cls}`) !== null);
    legend.classList.toggle("lab-key-has-lit", cls !== null);
  };
  const chunkMap = createMap(
    { svg: map, zoomIn, zoomOut, zoomReset, zoomLevel },
    (i) => {
      panels.light(i);
      lightKey(i === null ? null : (fileOfChunk.get(i) ?? null));
    },
    pinChunk,
  );
  // Hovering a file in the key lights its dots and fades the rest.
  const keyFile = (e: Event) => (e.target as Element).closest?.("li")?.querySelector(".lab-swatch")?.classList[1] ?? null;
  legend.addEventListener("pointerover", (e) => {
    const cls = keyFile(e);
    chunkMap.lightFile(cls);
    lightKey(cls);
  });
  legend.addEventListener("pointerleave", () => {
    chunkMap.lightFile(null);
    lightKey(null);
  });
  /** The chunk picked with a click on its dot, marked on the map and in stage 4 until unpinned. */
  let pinned: number | null = null;
  /**
   * Pins chunk `i` (a click on its dot), or unpins: null, or a second click on the pinned dot.
   * The strip stays where it is; only stage 4's own list moves, to bring the panel into sight.
   */
  function pinChunk(i: number | null) {
    pinned = i === pinned ? null : i;
    chunkMap.pin(pinned);
    panels.pin(pinned);
    if (pinned !== null) showPanel(pinned);
  }
  /** Scrolls stage 4's list to chunk `i`'s panel, unless the stage already shows all of it. */
  function showPanel(i: number) {
    const panel = panelsBox.querySelector<HTMLElement>(`.lab-panel[data-i="${i}"]`);
    const stage = panel?.closest<HTMLElement>(".lab-step");
    if (!panel || !stage) return;
    // The stage's heading sticks to its top (lab.css), so the panel goes just under it.
    const heading = stage.querySelector<HTMLElement>(":scope > h2")?.offsetHeight ?? 0;
    const [p, box] = [panel.getBoundingClientRect(), stage.getBoundingClientRect()];
    if (p.top >= box.top + heading && p.bottom <= box.bottom) return;
    const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    stage.scrollTo({ top: Math.max(0, p.top - box.top + stage.scrollTop - heading - PANEL_ROOM), behavior: still ? "instant" : "smooth" });
  }
  // Esc unpins, wherever the focus is: after a click on a dot it's on the page's body, outside the Lab.
  root.ownerDocument.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pinned !== null) pinChunk(null);
  });
  const panels = createPanels(panelsBox, (i) => chunkMap.light(i));

  /** The last chunks drawn, so Clear can draw them again without the question. */
  let lastDraw: { cs: Chunk[]; vectors: Float32Array[] } | null = null;
  /** The chunks the view was set for: new ones start again from the whole map. */
  let viewFor: Chunk[] | null = null;
  /** A map's principal components, kept for the last vectors, so a new question doesn't redo them. */
  let fitFor: { vectors: Float32Array[]; fit: ReturnType<typeof pca> } | null = null;

  function clearMap(why: string) {
    lastDraw = null;
    pinned = null;
    chunkMap.clear();
    panels.clear();
    legend.replaceChildren();
    mapStatus.textContent = why;
  }

  /** Draws the map and the panels for chunks `cs`, ranked by `all` once there's a question (`q`). */
  function drawMap(cs: Chunk[], vectors: Float32Array[], all: Ranked[] | null, q: Float32Array | null) {
    // How many numbers the embedder in use gives: 384 for MiniLM, 768 for the bigger ones.
    if (vectors.length > 0) for (const d of root.querySelectorAll(".lab-dims")) d.textContent = String(vectors[0].length);
    lastDraw = { cs, vectors };
    const sources = [...new Set(cs.map((c) => c.source))];
    const byFile = sources.length > 1;
    const shared = commonFolder(sources);
    const ranks = new Map(all?.map((r, k) => [r.index, { score: r.score, rank: k + 1 }]));
    const asked = all ? (lastQuestion?.text ?? null) : null;
    const panelItems = (mapRank: number[] | null): PanelItem[] =>
      cs.map((c) => ({
        i: c.index,
        file: c.source.slice(shared.length),
        paragraph: c.paragraph,
        heading: c.heading,
        words: c.words,
        text: c.text,
        cls: byFile ? fileClass(c.source) : "",
        score: ranks.get(c.index)?.score ?? null,
        rank: ranks.get(c.index)?.rank ?? null,
        mapRank: mapRank?.[c.index] ?? null,
      }));
    // A pin is for the chunks it was made on.
    if (viewFor !== cs && pinned !== null) pinChunk(null);
    if (cs.length < 3) {
      viewFor = null;
      chunkMap.clear();
      legend.replaceChildren();
      mapStatus.textContent = `A map needs at least 3 chunks; this text has ${cs.length}. The scores below still work.`;
      panels.show(panelItems(null), asked, topK());
      return;
    }
    const started = performance.now();
    if (fitFor?.vectors !== vectors) fitFor = { vectors, fit: pca(vectors) };
    const fit = fitFor.fit;
    const qPoint = q ? project(fit, q) : null;
    const ms = performance.now() - started;
    // With more than one file, each dot takes its file's colour, with a key under the map.
    map.classList.toggle("lab-map-files", byFile);
    fileOfChunk = new Map(byFile ? cs.map((c) => [c.index, fileClass(c.source)]) : []);
    legend.replaceChildren();
    if (byFile)
      for (const name of sources) {
        const item = document.createElement("li");
        item.title = name;
        item.append(swatch(name), name.slice(shared.length));
        legend.append(item);
      }
    // Two chunks can share a text (a repeated paragraph): the repeats are numbered, so each keeps its own dot.
    const seen = new Map<string, number>();
    const items: MapItem[] = cs.map((c) => {
      const base = `${c.source}\u0000${c.text}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const r = ranks.get(c.index);
      return {
        i: c.index,
        key: `${base}\u0000${n}`,
        point: fit.points[c.index],
        text: c.text,
        file: byFile ? c.source.slice(shared.length) : "",
        cls: byFile ? fileClass(c.source) : "",
        rank: r?.rank ?? null,
      };
    });
    chunkMap.draw({ items, q: qPoint, qTitle: `the question: ${lastQuestion?.text ?? ""}`, labelAll: LABEL_ALL, topK: topK() }, viewFor !== cs);
    viewFor = cs;
    panels.show(panelItems(qPoint ? mapRanks(fit.points, qPoint) : null), asked, topK());
    const kept = fit.explained[0] + fit.explained[1];
    mapStatus.textContent =
      `Mapped ${cs.length} chunks in ${ms.toFixed(0)} ms. The map keeps ${percent(kept)} of how the chunks differ; the other ${percent(1 - kept)} doesn't show here.` +
      (cs.length > LABEL_ALL ? ` With this many, only the ${topK() === 1 ? "retrieved chunk is" : `${topK()} retrieved are`} numbered; hover over a dot for the rest.` : "") +
      (qPoint ? "" : " Ask a question to place it on the map.");
  }

  const updateSliders = (from: "size" | "overlap") => {
    const c = clampOverlap(Number(size.value), Number(overlap.value));
    overlap.max = String(c.max);
    overlap.value = String(c.overlap);
    sizeOut.textContent = `${size.value} words`;
    overlapOut.textContent = `${overlap.value} words`;
    sliderHint.textContent =
      from === "size" && c.lowered
        ? `Overlap lowered to ${c.overlap}: it stays at most half the size.`
        : Number(size.value) > 190 && embedderSpec.id === "all-minilm-l6-v2"
          ? `Above about 190 words, ${embedderSpec.name} reads only the start of a chunk. It stops at 256 tokens.`
          : "A paragraph longer than the chunk size is cut into several chunks. Each chunk repeats the last words of the one before it: that is the overlap. The overlap is at most half the size.";
  };
  for (const [slider, name] of [
    [size, "size"],
    [overlap, "overlap"],
  ] as const) {
    // While dragging: the new chunks, counted (instant). On release: embed and map them.
    slider.addEventListener("input", () => {
      updateSliders(name);
      rechunk();
      window.clearTimeout(mapTimer);
      if (embedder && chunks.length > 0) embedText.textContent = `Release the slider to embed these ${chunks.length} chunks and redraw the map.`;
    });
    slider.addEventListener("change", () => {
      usage("chunking", options());
      scheduleMap(0);
    });
  }

  // Where the text is cut: a new choice re-chunks, embeds and maps at once, like a released slider.
  const CUT_HINTS: Record<ChunkBy, string> = {
    paragraph: "Every blank line starts a new chunk. A heading is a paragraph like any other: a short chunk of its own.",
    heading:
      "Every blank line and every Markdown heading (a line starting with #) starts a new chunk. The heading lines aren't chunks: each chunk carries the headings it sits under, and the embedder and the prompt read them before its text.",
  };
  for (const cut of cuts)
    cut.addEventListener("change", () => {
      cutHint.textContent = CUT_HINTS[cutBy()];
      rechunk();
      usage("chunking", options());
      scheduleMap(0);
    });

  // ---- stage 4's count: how many of the ranked chunks are retrieved into the prompt ----
  const chunkCount = (n: number) => `${n} chunk${n === 1 ? "" : "s"}`;
  const showTopK = () => {
    topkOut.textContent = chunkCount(topK());
    for (const t of root.querySelectorAll(".lab-topk")) t.textContent = chunkCount(topK());
  };
  topk.addEventListener("input", () => {
    showTopK();
    // Only the ranks' cut moves: the same chunks and the same question, drawn again.
    if (lastDraw && lastQuestion) {
      drawMap(lastDraw.cs, lastDraw.vectors, rank(lastDraw.cs, lastDraw.vectors, lastQuestion.vector), lastQuestion.vector);
      if (answer.textContent !== "" && askedWith === lastDraw.cs) {
        const was = !stale.hidden;
        const now = askedTopK !== topK();
        markStale(now);
        // Back at the count it was written with: the answer stands again.
        if (was && !now) setStatus(ragStatus, "Written.", "lab-good");
      }
    }
  });
  topk.addEventListener("change", () => usage("retrieval", { topK: topK() }));

  // ---- stage 2: the reader's files, a list to open them from, and one editor ----
  const wordCount = (t: string) => (t.trim() === "" ? 0 : t.trim().split(/\s+/).length);
  /** The word count shown beside each file, so typing updates one line, not the list. */
  const wordsShown = new Map<Doc, HTMLElement>();
  const sortDocs = () => docs.sort((a, b) => a.name.localeCompare(b.name));
  /** Redraws the list of files, the open one marked. */
  function drawDocs() {
    docList.replaceChildren();
    wordsShown.clear();
    // The folder every file shares is said once, above the list, so each row shows what tells it apart.
    const shared = docs.length > 1 ? commonFolder(docs.map((d) => d.name)) : "";
    docsRoot.textContent = shared;
    docsRoot.hidden = shared === "";
    for (const d of docs) {
      const item = document.createElement("li");
      item.className = d === openDoc ? "lab-doc lab-doc-open" : "lab-doc";
      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "lab-doc-pick";
      pick.title = d.name;
      if (d === openDoc) pick.setAttribute("aria-current", "true");
      const shown = d.name.slice(shared.length);
      const slash = shown.lastIndexOf("/");
      if (slash >= 0) {
        const dir = document.createElement("span");
        dir.className = "lab-doc-dir";
        dir.textContent = shown.slice(0, slash + 1);
        pick.append(dir);
      }
      const base = document.createElement("span");
      base.className = "lab-doc-name";
      base.textContent = shown.slice(slash + 1);
      const words = document.createElement("span");
      words.className = "lab-doc-words";
      words.textContent = `${wordCount(d.text)} words`;
      wordsShown.set(d, words);
      pick.append(base, words);
      pick.prepend(swatch(d.name));
      pick.addEventListener("click", () => showDoc(d));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "lab-doc-remove";
      remove.textContent = "✕";
      remove.title = `Remove ${d.name}`;
      remove.setAttribute("aria-label", remove.title);
      remove.addEventListener("click", () => removeDoc(d));
      item.append(pick, remove);
      docList.append(item);
    }
    docList.classList.toggle("lab-docs-one", docs.length < 2);
    clearDocs.disabled = docs.length === 0;
    docName.disabled = openDoc === null;
    if (openDoc === null) docName.value = "";
  }
  /** Opens `d` in the editor, or empties the editor for null. */
  function showDoc(d: Doc | null) {
    openDoc = d;
    docName.value = d?.name ?? "";
    text.value = d?.text ?? "";
    drawDocs();
  }
  /** The files changed: chunk them again and, after `delay` ms, embed and map them. */
  function docsChanged(delay = 0) {
    window.clearTimeout(pasteTimer);
    rechunk();
    scheduleMap(delay);
  }
  function removeDoc(d: Doc) {
    const at = docs.indexOf(d);
    docs = docs.filter((x) => x !== d);
    if (openDoc === d) showDoc(docs[Math.min(at, docs.length - 1)] ?? null);
    else drawDocs();
    setFileStatus(`Removed "${d.name}".`);
    docsChanged();
  }
  clearDocs.addEventListener("click", () => {
    docs = [];
    showDoc(null);
    setFileStatus("Removed every file.");
    docsChanged();
  });
  /** Adds an empty file under a name no other file has, opens it, and puts the cursor in its name. */
  function createDoc(name = "untitled.md"): Doc {
    const d = { name: freeName(name, docs.map((x) => x.name)), text: "" };
    docs.push(d);
    sortDocs();
    return d;
  }
  newDoc.addEventListener("click", () => {
    showDoc(createDoc());
    setFileStatus("A new, empty file. Name it, then write or paste its text.");
    docName.focus();
    docName.select();
    docsChanged();
  });
  // A rename lands when the reader leaves the name or presses Enter, so the list doesn't reorder under each key.
  docName.addEventListener("change", () => {
    const d = openDoc;
    if (!d) return;
    const wanted = docName.value.trim().replace(/^\/+/, "");
    if (wanted === "" || wanted === d.name) {
      docName.value = d.name;
      return;
    }
    d.name = freeName(wanted, docs.filter((x) => x !== d).map((x) => x.name));
    docName.value = d.name;
    sortDocs();
    drawDocs();
    docsChanged();
  });
  docName.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) text.focus();
  });

  /** Text pasted or typed counts as a document once the reader stops for a second, as the map waits. */
  let pasteTimer = 0;
  text.addEventListener("input", () => {
    setFileStatus("");
    // Typing with no file open starts one, so pasting still just works.
    if (!openDoc) {
      openDoc = createDoc();
      docName.value = openDoc.name;
      drawDocs();
    }
    openDoc.text = text.value;
    const shown = wordsShown.get(openDoc);
    if (shown) shown.textContent = `${wordCount(openDoc.text)} words`;
    rechunk();
    if (embedder && chunks.length > 0) embedText.textContent = "Embedding when you stop typing…";
    scheduleMap(1000);
    window.clearTimeout(pasteTimer);
    pasteTimer = window.setTimeout(() => {
      if (chunks.length > 0) usage("document", { source: "paste", files: docs.length, chunks: chunks.length });
    }, 1000);
  });
  question.addEventListener("input", ready);
  // Clear empties the question and takes it off the map and the lists in step 4. The answers stay until the next Ask.
  clearQuestion.addEventListener("click", () => {
    question.value = "";
    lastQuestion = null;
    embedStatus.textContent = "";
    if (lastDraw) drawMap(lastDraw.cs, lastDraw.vectors, null, null);
    ready();
    question.focus();
  });
  // Enter in the question asks, as a form would; not a <form>, since the CSP has form-action 'none'.
  question.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    if (!ask.disabled) ask.click();
  });

  /** Reads the .txt and .md files among `picked` into the list. A file whose name is already there replaces it. */
  async function readFiles(picked: File[], source: "file" | "folder") {
    // A folder's own hidden files and folders (.git, .obsidian) aren't the reader's text.
    const path = (f: File) => f.webkitRelativePath || f.name;
    const readable = picked.filter((f) => isTextFile(f.name) && !path(f).split("/").some((part) => part.startsWith(".")));
    const skipped = picked.length - readable.length;
    if (readable.length === 0) {
      setFileStatus(picked.length === 1 ? `"${picked[0].name}" isn't a .txt or .md file, so the Lab didn't read it.` : `None of those ${picked.length} files is a .txt or .md file, so the Lab read none.`);
      return;
    }
    let bytes = 0;
    let first: Doc | null = null;
    for (const f of readable) {
      const name = path(f);
      const t = await f.text();
      bytes += f.size;
      let d = docs.find((x) => x.name === name);
      if (d) d.text = t;
      else docs.push((d = { name, text: t }));
      first ??= d;
    }
    sortDocs();
    showDoc(first);
    const what = readable.length === 1 ? `"${path(readable[0])}"` : `${readable.length} files`;
    setFileStatus(`Read ${what}, ${formatBytes(bytes)}, from your disk.` + (skipped > 0 ? ` Skipped ${skipped} that ${skipped === 1 ? "isn't" : "aren't"} .txt or .md.` : ""));
    docsChanged();
    usage("document", { source, files: docs.length, chunks: chunks.length });
  }
  addFiles.addEventListener("click", () => file.click());
  addFolder.addEventListener("click", () => folder.click());
  for (const [input, source] of [
    [file, "file"],
    [folder, "folder"],
  ] as const) {
    input.addEventListener("change", async () => {
      const picked = [...(input.files ?? [])];
      if (picked.length === 0) return;
      await readFiles(picked, source);
      // So picking the same file again reads it again.
      try {
        input.value = "";
      } catch {
        // A test's stand-in files can't be cleared.
      }
    });
  }

  /**
   * Adds a GitHub gist's .txt and .md files, under a folder named for the
   * gist. The API gives each file's text up to 1 MB; a longer one is read
   * from its raw link. Only the gist's id goes to GitHub.
   */
  async function readGist(typed: string, sample?: SampleGist) {
    const id = sample?.id ?? gistId(typed);
    if (!id) {
      setFileStatus("That isn't a gist link or id. Paste the gist's page, like https://gist.github.com/octocat/6cad326836d38bd3a7ae, or the id at its end.");
      return;
    }
    gistLoad.disabled = true;
    sampleLoad.disabled = true;
    setFileStatus(sample ? `Asking GitHub for the sample "${sample.title}"…` : `Asking GitHub for gist ${id}…`);
    try {
      const res = await runtime.fetch(gistApiUrl(id, sample?.revision), { headers: { Accept: "application/vnd.github+json" } });
      if (!res.ok) {
        setFileStatus(gistProblem(res.status, res.headers.get("x-ratelimit-remaining")));
        return;
      }
      const gist = await res.json();
      const got = gistFiles(gist, sample && sampleFolder(sample.title));
      const { summary, questions } = gistQuestions(gist.description);
      if (got.readable.length === 0) {
        setFileStatus(got.skipped.length === 0 ? "That gist has no files." : `None of that gist's ${got.skipped.length === 1 ? "file" : `${got.skipped.length} files`} is a .txt or .md file, so the Lab read none.`);
        return;
      }
      // Every file's text first, so a failed read leaves the list as it was.
      const texts = await Promise.all(got.readable.map(gistText));
      // A sample replaces the files; a reader's own gist joins them.
      if (sample) docs = [];
      let bytes = 0;
      let first: Doc | null = null;
      for (const [i, f] of got.readable.entries()) {
        const t = texts[i];
        bytes += new TextEncoder().encode(t).length;
        let d = docs.find((x) => x.name === f.name);
        if (d) d.text = t;
        else docs.push((d = { name: f.name, text: t }));
        first ??= d;
      }
      sortDocs();
      showDoc(first);
      const what = got.readable.length === 1 ? `"${got.readable[0].name}"` : `${got.readable.length} files`;
      const skipped = got.skipped.length;
      const read = sample
        ? `Using the sample "${sample.title}": ${got.readable.length === 1 ? "one file" : `${got.readable.length} files`} summarized from Wikipedia, CC BY-SA 4.0.`
        : `Read ${what}, ${formatBytes(bytes)}, from gist ${id}.` + (skipped > 0 ? ` Skipped ${skipped} that ${skipped === 1 ? "isn't" : "aren't"} .txt or .md.` : "");
      // Every sample is Wikipedia text (SAMPLE_GISTS), which `read` says; its description would repeat the count and add the revision.
      const about = sample ? "" : summary;
      const lead = [read, about, questions.length > 0 ? "Questions to try:" : ""].filter((x) => x !== "").join(" ");
      showSamplePrompts(lead, questions);
      if (!sample) gistInput.value = "";
      docsChanged();
      usage("document", { source: sample ? "sample" : "gist", files: docs.length, chunks: chunks.length });
    } catch (e) {
      setFileStatus(`The Lab couldn't reach GitHub for the gist (${e instanceof Error ? e.message : String(e)}). Check the connection and try again.`);
    } finally {
      gistLoad.disabled = gistInput.value.trim() === "";
      sampleLoad.disabled = false;
    }
  }
  /** A gist file's whole text: what the API gave, or its raw link when the API cut it short. */
  async function gistText(f: GistFile): Promise<string> {
    if (!f.truncated && f.content !== undefined) return f.content;
    if (!f.raw_url) throw new Error(`no link to the rest of ${f.filename}`);
    const res = await runtime.fetch(f.raw_url);
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${f.filename}`);
    return res.text();
  }
  gistInput.addEventListener("input", () => {
    gistLoad.disabled = gistInput.value.trim() === "";
  });
  gistInput.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    if (!gistLoad.disabled) gistLoad.click();
  });
  gistLoad.addEventListener("click", () => void readGist(gistInput.value));
  // The samples' menu, by title; with none listed, the samples' box stays hidden.
  sampleChoice.replaceChildren(
    ...samples.map((g, i) => {
      const o = document.createElement("option");
      o.value = String(i);
      o.textContent = g.title;
      return o;
    }),
  );
  samplesWell.hidden = samples.length === 0;
  sampleLoad.addEventListener("click", () => {
    const chosen = samples[Number(sampleChoice.value)];
    if (chosen) void readGist("", chosen);
  });

  /** Embeddings of texts (at most one batch), mean-pooled and normalized, one embedder call at a time. */
  function embed(texts: string[]): Promise<Float32Array[]> {
    const run = embedQueue.then(() => embedder!.embed(texts));
    embedQueue = run.catch(() => undefined);
    return run;
  }

  let firstAnswer = true;
  /** The chunks the shown answer with retrieval was retrieved from. */
  let askedWith: Chunk[] | null = null;
  /** The model alone's last answer: reused for the same question, since its prompt is the question alone and decoding is greedy. */
  let aloneLast: { question: string; promptTokens: number; firstMs: number } | null = null;
  const ragTick = ticker(speed);
  const aloneTick = ticker(aloneSpeed);

  type Run = { promptTokens: number; firstMs: number; tokPerSec: number };
  /** Writes one answer from `messages` into `out`, streaming, with its prompt shown in `shown` and its speed in `speedEl`. */
  async function write(messages: Message[], shown: HTMLElement, out: HTMLElement, speedEl: HTMLElement, tick: ReturnType<typeof ticker>): Promise<Run> {
    const gen = generator!;
    const promptText = gen.promptText(messages);
    shown.textContent = promptText;
    const promptTokens = gen.countTokens(promptText);
    tick.start(firstAnswer ? `Reading the prompt, ${promptTokens} tokens (the first answer takes longest while the GPU compiles its shaders)…` : `Reading the prompt, ${promptTokens} tokens…`);
    let tokens = 0;
    let first = 0;
    const started = performance.now();
    try {
      await gen.generate(messages, {
        text: (t) => {
          out.textContent += t;
        },
        token: () => {
          if (tokens++ === 0) {
            first = performance.now();
            tick.stop();
            speedEl.textContent = "Writing…";
          }
        },
      });
    } finally {
      tick.stop();
    }
    firstAnswer = false;
    const end = performance.now();
    const decode = tokens > 1 ? tokensPerSecond(tokens - 1, end - first) : 0;
    speedEl.textContent = `${tokens} tokens in ${seconds(end - started)} s: the first after ${seconds(first - started)} s, then ${decode} tok/s.`;
    return { promptTokens, firstMs: first - started, tokPerSec: decode };
  }

  ask.addEventListener("click", async () => {
    if (!generator || !embedder) return;
    busy = true;
    ready();
    const qText = question.value.trim();
    usage("ask", { chunks: chunks.length, ...options(), topK: topK() });
    const reuse = aloneReusable(aloneLast, qText);
    prompt.textContent = "";
    answer.textContent = "";
    speed.textContent = "";
    markStale(false);
    setStatus(ragStatus, "Retrieving: embedding the question and ranking the chunks…");
    if (reuse) {
      setStatus(aloneStatus, "Same question as last time: the same prompt gives the same answer (greedy decoding), so it's reused rather than written again.", "lab-waiting");
    } else {
      alonePrompt.textContent = "";
      aloneAnswer.textContent = "";
      aloneSpeed.textContent = "";
      aloneSavedLine.textContent = "";
      setStatus(aloneStatus, "Waiting: the GPU writes one answer at a time, and this one comes second.", "lab-waiting");
    }
    let current: HTMLElement = ragStatus;
    /** Where a failure would be: the chunks' embedding run (which counts its own), the question's, or an answer. */
    let stage: "chunks" | Extract<Stage, "embed" | "generate"> = "chunks";
    try {
      window.clearTimeout(mapTimer);
      const { cs, done } = embeddings();
      const vectors = await done;
      if (!vectors) {
        embedStatus.textContent = "The text changed while it was being embedded. Ask again.";
        setStatus(ragStatus, "The text changed while it was being embedded. Ask again.");
        if (!reuse) setStatus(aloneStatus, "Not asked: Ask again.");
        return;
      }
      const qStarted = performance.now();
      stage = "embed";
      const [q] = await embed(embedInputs(embedderSpec, [qText], "query"));
      const embedMs = performance.now() - qStarted;
      embedStatus.textContent = `The question took ${embedMs.toFixed(0)} ms to embed; the ${cs.length} chunks' embeddings are from step 3.`;
      lastQuestion = { text: qText, vector: q };
      askedWith = cs;
      askedTopK = topK();

      const all = rank(cs, vectors, q);
      const retrievalMs = performance.now() - qStarted;
      drawMap(cs, vectors, all, q);
      const top = all.slice(0, askedTopK);

      setStatus(ragStatus, "Writing this answer now.");
      stage = "generate";
      const rag = await write(
        buildMessages(
          top.map(chunkInput),
          qText,
        ),
        prompt,
        answer,
        speed,
        ragTick,
      );
      usage("answer", { mode: "rag", firstTokenMs: Math.round(rag.firstMs), tokPerSec: rag.tokPerSec });
      setStatus(ragStatus, "Written.", "lab-good");

      if (!reuse) {
        current = aloneStatus;
        setStatus(aloneStatus, "Writing this answer now.");
        const alone = await write(buildAloneMessages(qText), alonePrompt, aloneAnswer, aloneSpeed, aloneTick);
        aloneLast = { question: qText, promptTokens: alone.promptTokens, firstMs: alone.firstMs };
        usage("answer", { mode: "alone", firstTokenMs: Math.round(alone.firstMs), tokPerSec: alone.tokPerSec });
        setStatus(aloneStatus, "Written.", "lab-good");
      } else {
        setStatus(aloneStatus, "Reused from the last time you asked this question: the same prompt gives the same answer (greedy decoding).", "lab-good");
      }
      if (aloneLast) {
        aloneSavedLine.textContent = aloneSaved({ retrievalMs, ragPromptTokens: rag.promptTokens, alonePromptTokens: aloneLast.promptTokens, ragFirstMs: rag.firstMs, aloneFirstMs: aloneLast.firstMs });
      }
    } catch (err) {
      if (stage !== "chunks") usage("error", { stage });
      setStatus(current, `Failed: ${message(err)}`, "lab-bad");
      if (current === ragStatus && !reuse) setStatus(aloneStatus, "Not asked, since the answer with retrieval failed.");
      console.error(err);
    } finally {
      busy = false;
      ready();
    }
  });
  // A reload can bring back the sliders' last values: start from what's on the page.
  updateSliders("overlap");
  cutHint.textContent = CUT_HINTS[cutBy()];
  showTopK();
  drawDocs();
  rechunk();
  ready();
}
