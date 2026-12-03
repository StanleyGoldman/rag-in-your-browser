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
  chunkPlace,
  clampView,
  MAP_HOME,
  MAP_MAX_ZOOM,
  panBy,
  zoomAt,
  type MapView,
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
  formatScore,
  GENERATOR,
  HUB_HOST,
  hubOffer,
  joinParts,
  LOADING_MARKER,
  memoryWarning,
  modelSize,
  storageSummary,
  storedState,
  type HubOffer,
  isTextFile,
  modelPath,
  pca,
  placeLabels,
  plotScale,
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
import { LAB_HTML } from "./markup";
import type { Embedder, Generator, LoadProgress, Runtime } from "./runtime";
import { GARDEN, GARDEN_NAME, SAMPLE, SAMPLE_FILE, SAMPLE_NAME } from "./sample";
import { showVersion, VERSION } from "./version";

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

/** Draws the Lab into `root`, replacing what's in it, and runs it on `runtime`. Resolves once the WebGPU check is done. */
export async function mount(root: HTMLElement, runtime: Runtime): Promise<void> {
  root.classList.add("lab");
  root.classList.remove("lab-ready");
  root.innerHTML = LAB_HTML;
  showVersion(root, VERSION);
  const { store } = runtime;
  const gpuStatus = el<HTMLElement>(root, "lab-gpu-status");
  const gpuTried = el<HTMLElement>(root, "lab-gpu-tried");
  const requests = el<HTMLOListElement>(root, "lab-requests");
  const sample = el<HTMLButtonElement>(root, "lab-sample");
  const sampleMany = el<HTMLButtonElement>(root, "lab-sample-many");
  const file = el<HTMLInputElement>(root, "lab-file");
  const folder = el<HTMLInputElement>(root, "lab-folder");
  const newDoc = el<HTMLButtonElement>(root, "lab-new");
  const addFiles = el<HTMLButtonElement>(root, "lab-add-files");
  const addFolder = el<HTMLButtonElement>(root, "lab-add-folder");
  const clearDocs = el<HTMLButtonElement>(root, "lab-clear");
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
  const text = el<HTMLTextAreaElement>(root, "lab-text");
  const chunksLine = el<HTMLElement>(root, "lab-chunks");
  const question = el<HTMLInputElement>(root, "lab-question");
  const ask = el<HTMLButtonElement>(root, "lab-ask");
  const clearQuestion = el<HTMLButtonElement>(root, "lab-clear-question");
  const askHint = el<HTMLElement>(root, "lab-ask-hint");
  const embedStatus = el<HTMLElement>(root, "lab-embed-status");
  const retrieved = el<HTMLOListElement>(root, "lab-retrieved");
  const ranked = el<HTMLOListElement>(root, "lab-ranked");
  const prompt = el<HTMLElement>(root, "lab-prompt");
  const answer = el<HTMLElement>(root, "lab-answer");
  const speed = el<HTMLElement>(root, "lab-speed");
  const size = el<HTMLInputElement>(root, "lab-size");
  const overlap = el<HTMLInputElement>(root, "lab-overlap");
  const sizeOut = el<HTMLOutputElement>(root, "lab-size-out");
  const overlapOut = el<HTMLOutputElement>(root, "lab-overlap-out");
  const sliderHint = el<HTMLElement>(root, "lab-slider-hint");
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
  root.querySelector(".lab-pills")!.addEventListener("click", (e) => {
    const pill = (e.target as Element).closest<HTMLAnchorElement>("a.lab-pill");
    if (!pill) return;
    e.preventDefault();
    showStage(Number(pill.dataset.stage));
  });

  // ---- WebGPU, or stop ----
  const picked = await pickAdapter(runtime.gpu);
  for (const t of picked.tried) line(gpuTried, t);
  if (!picked.ok) {
    usage("gpu", { ready: false, f16: false });
    gpuStatus.textContent =
      picked.reason === "no-webgpu"
        ? "This browser has no WebGPU, so the Lab can't run here. Try a current Chrome or Edge on a desktop, or see How to turn WebGPU on below. There is no slower fallback."
        : picked.reason === "no-adapter"
          ? "WebGPU is here, but the browser gave the Lab no GPU to use: it's turned off or the GPU is blocklisted. On Linux this is the usual case; see How to turn WebGPU on below. The Lab can't run here as it is."
          : "WebGPU is here, but no GPU it offers can run this model: it needs a real GPU with the shader-f16 feature, which many phones and older GPUs lack. In Chrome on Linux, turning Vulkan on can fix this; see How to turn WebGPU on below. The Lab can't run here as it is.";
    (root.querySelector("#lab-gpu-help") as HTMLDetailsElement | null)?.setAttribute("open", "");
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

  // Everything else the page loads from here on (ORT's .wasm and its factory) is a network request; list those too.
  runtime.watchResources((url, bytes) => line(requests, `${url} → network, ${formatBytes(bytes)}`, "lab-net"));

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
    const missing = (["generator", "embedder"] as const).filter((k) => (k === "generator" ? !generator : !embedder) && !loading.has(k));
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
    if (busy) sliderHint.textContent = SLIDERS_WAIT;
    else if (sliderHint.textContent === SLIDERS_WAIT) updateSliders("overlap");
  };

  // ---- stage 1's gauge: the GPU memory the Lab is using (gpu-memory.ts) ----
  const memBox = el<HTMLElement>(root, "lab-mem");
  let memTimer = 0;
  /** Redraws the gauge: a bar per part, side by side, and a mark at about what the generator needs. */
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
    const mark = el<HTMLElement>(root, "lab-mem-mark");
    mark.setAttribute("x1", at(need));
    mark.setAttribute("x2", at(need));
    el<HTMLElement>(root, "lab-mem-total").textContent = formatBytes(total);
    el<HTMLElement>(root, "lab-mem-need").textContent = `▲ about ${memoryNeed(spec)} GB: what ${spec.name} needs`;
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
    for (const t of root.querySelectorAll(".lab-need")) t.textContent = `${memoryNeed(chosen.generator)} GB`;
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
      else clearMap("Waiting for the embedder (step 1b) to load…");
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
  const options = () => ({ size: Number(size.value), overlap: Number(overlap.value) });

  const describeChunks = () => {
    const { size: n, overlap: o } = options();
    const paragraphs = new Set(chunks.map((c) => `${c.source}\n${c.paragraph}`)).size;
    const files = new Set(chunks.map((c) => c.source)).size;
    const cut = chunks.length - paragraphs;
    chunksLine.textContent =
      chunks.length === 0
        ? "No text yet."
        : `${chunks.length} chunk${chunks.length === 1 ? "" : "s"} from ${paragraphs} paragraph${paragraphs === 1 ? "" : "s"} in ${files} file${files === 1 ? "" : "s"}: a paragraph of up to ${n} words is one chunk, a longer one is cut into ${n}-word chunks overlapping by ${o}` +
          (cut > 0 ? ` (${cut} more chunk${cut === 1 ? "" : "s"} than paragraphs).` : `. Every paragraph here fits in one chunk; lower the size to cut them.`);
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
      const vs = await embed(embedInputs(embedderSpec, cs.slice(i, i + 16).map((c) => c.text), "passage"));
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
      embedText.textContent = `Load the embedder (step 1b) to embed these ${chunks.length} chunks and map them.`;
      clearMap("The map appears once the embedder is loaded (step 1b).");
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
      showRanked(all);
      if (answer.textContent !== "" && stale.hidden && askedWith !== cs) markStale(true);
    }
    drawMap(cs, vectors, all, lastQuestion?.vector ?? null);
  }

  const markStale = (on: boolean) => {
    stale.hidden = !on;
    if (on) setStatus(ragStatus, "Stale: the chunks changed since this answer. Ask again for one from the new chunks.", "lab-waiting");
    prompt.classList.toggle("lab-stale", on);
    answer.classList.toggle("lab-stale", on);
  };

  // ---- the map: PCA of the chunks' embeddings, drawn as SVG (no inline style: the CSP) ----
  const SVG = "http://www.w3.org/2000/svg";
  /** Above this many chunks only the top 3 get numbers; the rest have theirs in the tooltip. */
  const LABEL_ALL = 40;
  function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element, cls?: string): SVGElementTagNameMap[K] {
    const node = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (cls) node.setAttribute("class", cls);
    parent.append(node);
    return node;
  }
  const percent = (f: number) => `${Math.round(f * 100)}%`;
  const snippet = (s: string) => (s.length > 90 ? `${s.slice(0, 90)}…` : s);

  /** The last map drawn, to draw again at a new width: the SVG's user units are its CSS pixels. */
  let lastDraw: { cs: Chunk[]; vectors: Float32Array[]; all: Ranked[] | null; q: Float32Array | null; width: number } | null = null;
  new ResizeObserver(() => {
    if (!lastDraw) return;
    const width = Math.max(280, Math.round(map.getBoundingClientRect().width));
    if (width !== lastDraw.width) drawMap(lastDraw.cs, lastDraw.vectors, lastDraw.all, lastDraw.q, true);
  }).observe(map);

  // ---- zooming and panning the map: each change draws it again, so dots and labels keep their size ----
  let view: MapView = MAP_HOME;
  /** The map's size in its own units, and how many of them a CSS pixel is. */
  const mapBox = () => {
    const rect = map.getBoundingClientRect();
    const width = lastDraw?.width ?? 400;
    return { width, height: Math.round(width * 0.7), perPx: rect.width > 0 ? width / rect.width : 1, rect };
  };
  /** A pointer's place on the map, in the map's units. */
  const mapPoint = (e: { clientX: number; clientY: number }): [number, number] => {
    const { perPx, rect } = mapBox();
    return [(e.clientX - rect.left) * perPx, (e.clientY - rect.top) * perPx];
  };
  /** The chunks the view was set for: new ones start again from the whole map. */
  let viewFor: Chunk[] | null = null;
  /** A map's principal components, kept for the last vectors, so a drag doesn't redo them each frame. */
  let fitFor: { vectors: Float32Array[]; fit: ReturnType<typeof pca> } | null = null;
  function setView(next: MapView) {
    view = clampView(next);
    showView();
    if (lastDraw) drawMap(lastDraw.cs, lastDraw.vectors, lastDraw.all, lastDraw.q, true);
  }
  /** The zoom buttons and level, in line with the view. */
  function showView() {
    zoomOut.disabled = view.k <= 1;
    zoomIn.disabled = view.k >= MAP_MAX_ZOOM;
    zoomReset.disabled = view.k === 1;
    zoomLevel.textContent = `${view.k < 10 ? view.k.toFixed(1).replace(/\.0$/, "") : Math.round(view.k)}×`;
    map.classList.toggle("lab-map-zoomed", view.k > 1);
  }
  /** Zooms by `factor` around the map's centre, as the buttons do. */
  const zoomCentre = (factor: number) => {
    const { width, height } = mapBox();
    setView(zoomAt(view, factor, [width / 2, height / 2], { width, height }));
  };
  zoomIn.addEventListener("click", () => zoomCentre(2));
  zoomOut.addEventListener("click", () => zoomCentre(0.5));
  zoomReset.addEventListener("click", () => setView(MAP_HOME));
  map.addEventListener(
    "wheel",
    (e) => {
      if (!lastDraw) return;
      e.preventDefault();
      // A trackpad pinch arrives as a wheel with ctrlKey and small steps; a mouse wheel's are about 100.
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
      const { width, height } = mapBox();
      setView(zoomAt(view, factor, mapPoint(e), { width, height }));
    },
    { passive: false },
  );
  // One pointer drags the map; two pinch it.
  const pointers = new Map<number, [number, number]>();
  let pinchFrom = 0;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  map.addEventListener("pointerdown", (e) => {
    if (!lastDraw) return;
    pointers.set(e.pointerId, mapPoint(e));
    map.setPointerCapture?.(e.pointerId);
    map.classList.add("lab-map-dragging");
    if (pointers.size === 2) pinchFrom = spread();
  });
  map.addEventListener("pointermove", (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const now = mapPoint(e);
    const box = mapBox();
    if (pointers.size === 1) {
      pointers.set(e.pointerId, now);
      setView(panBy(view, now[0] - last[0], now[1] - last[1], box));
    } else if (pointers.size === 2) {
      pointers.set(e.pointerId, now);
      const d = spread();
      const [a, b] = [...pointers.values()];
      if (pinchFrom > 0) setView(zoomAt(view, d / pinchFrom, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], box));
      pinchFrom = d;
    }
  });
  const release = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    pinchFrom = pointers.size === 2 ? spread() : 0;
    if (pointers.size === 0) map.classList.remove("lab-map-dragging");
  };
  map.addEventListener("pointerup", release);
  map.addEventListener("pointercancel", release);

  function clearMap(why: string) {
    lastDraw = null;
    map.replaceChildren();
    legend.replaceChildren();
    mapStatus.textContent = why;
  }

  function drawMap(cs: Chunk[], vectors: Float32Array[], all: Ranked[] | null, q: Float32Array | null, resized = false) {
    // How many numbers the embedder in use gives: 384 for MiniLM, 768 for the bigger ones.
    if (vectors.length > 0) for (const d of root.querySelectorAll(".lab-dims")) d.textContent = String(vectors[0].length);
    if (cs.length < 3) {
      clearMap(`A map needs at least 3 chunks; this text has ${cs.length}. The scores below still work.`);
      return;
    }
    const started = performance.now();
    if (fitFor?.vectors !== vectors) fitFor = { vectors, fit: pca(vectors) };
    const fit = fitFor.fit;
    const qPoint = q ? project(fit, q) : null;
    const ms = performance.now() - started;
    // One user unit per CSS pixel, so the labels keep their size from a phone to a desktop.
    const W = Math.max(280, Math.round(map.getBoundingClientRect().width || 400));
    const H = Math.round(W * 0.7);
    map.setAttribute("viewBox", `0 0 ${W} ${H}`);
    // New chunks start from the whole map; a new question or width keeps the view.
    if (viewFor !== cs) {
      viewFor = cs;
      view = MAP_HOME;
      showView();
    }
    const home = plotScale(qPoint ? [...fit.points, qPoint] : fit.points, { width: W, height: H, pad: 22 });
    const to = (p: [number, number]): [number, number] => {
      const [x, y] = home(p);
      return [x * view.k + view.x * W, y * view.k + view.y * H];
    };
    /** Whether a spot is on the map as zoomed: only those get a label. */
    const inView = ([x, y]: [number, number]) => x >= 0 && x <= W && y >= 0 && y <= H;
    const scores = new Map(all?.map((r) => [r.index, r.score]));
    const top = new Set(all?.slice(0, TOP_K).map((r) => r.index));
    map.replaceChildren();
    svg("rect", { x: 0.5, y: 0.5, width: W - 1, height: H - 1 }, map, "lab-map-frame");
    svg("text", { x: W - 6, y: H - 6, "text-anchor": "end" }, map, "lab-map-axis").textContent = `→ axis 1: ${percent(fit.explained[0])} of the spread`;
    svg("text", { x: 10, y: H - 6, transform: `rotate(-90 10 ${H - 6})` }, map, "lab-map-axis").textContent = `→ axis 2: ${percent(fit.explained[1])}`;
    if (qPoint) {
      const [qx, qy] = to(qPoint);
      for (const i of top) {
        const [x, y] = to(fit.points[i]);
        svg("line", { x1: qx, y1: qy, x2: x, y2: y }, map, "lab-map-link");
      }
    }
    // Dots first, the top 3 last so they sit on the rest; then every label, placed so none overlaps an earlier one.
    const order = cs.map((c) => c.index).sort((a, b) => Number(top.has(a)) - Number(top.has(b)));
    // With more than one file, each dot takes its file's colour, with a key under the map.
    const sources = [...new Set(cs.map((c) => c.source))];
    const byFile = sources.length > 1;
    map.classList.toggle("lab-map-files", byFile);
    legend.replaceChildren();
    const shared = commonFolder(sources);
    if (byFile)
      for (const name of sources) {
        const item = document.createElement("li");
        item.title = name;
        item.append(swatch(name), name.slice(shared.length));
        legend.append(item);
      }
    for (const i of order) {
      const c = cs[i];
      const [x, y] = to(fit.points[i]);
      const g = svg("g", {}, map, `${top.has(i) ? "lab-pt lab-pt-top" : "lab-pt"}${byFile ? ` ${fileClass(c.source)}` : ""}`);
      const score = scores.get(i);
      svg("title", {}, g).textContent = `chunk ${i + 1} (${chunkPlace(c)})${score === undefined ? "" : `, score ${formatScore(score)}`}: ${snippet(c.text)}`;
      svg("circle", { cx: x, cy: y, r: top.has(i) ? 6 : 4 }, g);
    }
    // Font sizes match style.css; a monospace glyph is about 0.62 of its size wide.
    const labels: { at: [number, number]; text: string; cls: string; size: number }[] = [];
    for (const r of all?.slice(0, TOP_K) ?? []) if (inView(to(fit.points[r.index]))) labels.push({ at: to(fit.points[r.index]), text: `${r.index + 1} · ${formatScore(r.score)}`, cls: "lab-map-label lab-map-label-top", size: 12 });
    if (qPoint) {
      const [qx, qy] = to(qPoint);
      const g = svg("g", {}, map);
      svg("title", {}, g).textContent = `the question: ${lastQuestion?.text ?? ""}`;
      svg("path", { d: `M${qx} ${qy - 8}l8 8l-8 8l-8 -8z` }, g, "lab-map-q");
      if (inView([qx, qy])) labels.push({ at: [qx, qy], text: "Q", cls: "lab-map-qlabel", size: 12 });
    }
    if (cs.length <= LABEL_ALL) for (const i of order) if (!top.has(i) && inView(to(fit.points[i]))) labels.push({ at: to(fit.points[i]), text: String(i + 1), cls: "lab-map-label", size: 11 });
    const spots = placeLabels(
      labels.map(({ at: [x, y], text, size }) => ({ x, y, width: text.length * size * 0.62, height: size })),
      { width: W, height: H },
      { gap: 6 },
    );
    labels.forEach((l, k) => {
      svg("text", { x: spots[k].x, y: spots[k].y, "text-anchor": spots[k].anchor }, map, l.cls).textContent = l.text;
    });
    lastDraw = { cs, vectors, all, q, width: W };
    if (resized) return;
    const kept = fit.explained[0] + fit.explained[1];
    mapStatus.textContent =
      `Mapped ${cs.length} chunks in ${ms.toFixed(0)} ms. The two axes keep ${percent(kept)} of how the chunks differ; the other ${percent(1 - kept)} doesn't show here.` +
      (cs.length > LABEL_ALL ? ` With this many, only the top 3 are numbered; hover over a dot for the rest.` : "") +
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
        : Number(size.value) > 190
          ? "Above about 190 words the embedder reads only the start of a chunk (it stops at 256 word pieces)."
          : "A paragraph longer than the size is cut into windows that share the overlap's words. The overlap is at most half the size.";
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
    fileStatus.textContent = `Removed "${d.name}".`;
    docsChanged();
  }
  clearDocs.addEventListener("click", () => {
    docs = [];
    showDoc(null);
    fileStatus.textContent = "Removed every file.";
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
    fileStatus.textContent = "A new, empty file. Name it, then write or paste its text.";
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
    fileStatus.textContent = "";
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
    retrieved.replaceChildren();
    ranked.replaceChildren();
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

  /** Replaces every file with a sample's, opening its first. */
  function useSample(files: readonly Doc[], hint: string) {
    docs = files.map((d) => ({ ...d }));
    const first = docs[0];
    sortDocs();
    showDoc(first);
    fileStatus.textContent = hint;
    docsChanged();
    usage("document", { source: "sample", files: docs.length, chunks: chunks.length });
  }
  sample.addEventListener("click", () =>
    useSample(
      [{ name: SAMPLE_FILE, text: SAMPLE }],
      `Using the ${SAMPLE_NAME}, one file. Try "Who was the first keeper of the Harbor Point lighthouse, and how long did she keep the light?" Name the lighthouse: the model alone has no other way to know which one you mean. For retrieval by meaning, try "When did the storm wreck the boat shed?"`,
    ),
  );
  sampleMany.addEventListener("click", () =>
    useSample(
      GARDEN,
      `Using the ${GARDEN_NAME}, ${GARDEN.length} files in a folder. Try "When is the water shut off at the Alder Street garden?" or "What happens to my Alder Street plot if I stop looking after it?" Step 4 shows which file each chunk came from.`,
    ),
  );

  /** Reads the .txt and .md files among `picked` into the list. A file whose name is already there replaces it. */
  async function readFiles(picked: File[], source: "file" | "folder") {
    // A folder's own hidden files and folders (.git, .obsidian) aren't the reader's text.
    const path = (f: File) => f.webkitRelativePath || f.name;
    const readable = picked.filter((f) => isTextFile(f.name) && !path(f).split("/").some((part) => part.startsWith(".")));
    const skipped = picked.length - readable.length;
    if (readable.length === 0) {
      fileStatus.textContent =
        picked.length === 1 ? `"${picked[0].name}" isn't a .txt or .md file, so the Lab didn't read it.` : `None of those ${picked.length} files is a .txt or .md file, so the Lab read none.`;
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
    fileStatus.textContent = `Read ${what}, ${formatBytes(bytes)}, from your disk.` + (skipped > 0 ? ` Skipped ${skipped} that ${skipped === 1 ? "isn't" : "aren't"} .txt or .md.` : "");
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

  /** Embeddings of texts (at most one batch), mean-pooled and normalized, one embedder call at a time. */
  function embed(texts: string[]): Promise<Float32Array[]> {
    const run = embedQueue.then(() => embedder!.embed(texts));
    embedQueue = run.catch(() => undefined);
    return run;
  }

  const showRanked = (all: Ranked[]) => {
    const top = all.slice(0, TOP_K);
    retrieved.replaceChildren();
    ranked.replaceChildren();
    for (const r of top) line(retrieved, `${formatScore(r.score)}  chunk ${r.index + 1} (${chunkPlace(r)}): ${r.text}`);
    for (const r of all) line(ranked, `${formatScore(r.score)}  chunk ${r.index + 1} (${chunkPlace(r)}): ${r.text}`, top.includes(r) ? "lab-top" : undefined);
  };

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
    usage("ask", { chunks: chunks.length, ...options() });
    const reuse = aloneReusable(aloneLast, qText);
    retrieved.replaceChildren();
    ranked.replaceChildren();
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

      const all = rank(cs, vectors, q);
      const retrievalMs = performance.now() - qStarted;
      showRanked(all);
      drawMap(cs, vectors, all, q);
      const top = all.slice(0, TOP_K);

      setStatus(ragStatus, "Writing this answer now.");
      stage = "generate";
      const rag = await write(
        buildMessages(
          top.map((r) => r.text),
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
  drawDocs();
  rechunk();
  ready();
}
