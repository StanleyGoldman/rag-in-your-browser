// The RAG in your browser Lab: check WebGPU, load two models, downloaded from
// Hugging Face or from folders the reader picks (Qwen3 0.6B writes,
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
import {
  aloneReusable,
  aloneSaved,
  buildAloneMessages,
  buildMessages,
  checkFolder,
  chunkText,
  clampOverlap,
  EMBEDDER,
  folderFiles,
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
  type ModelSpec,
  type Picked,
  type Ranked,
} from "./logic";
import { LAB_HTML } from "./markup";
import type { Embedder, Generator, LoadProgress, Runtime } from "./runtime";
import { SAMPLE, SAMPLE_NAME } from "./sample";
import { showVersion, VERSION } from "./version";

const LOCAL_MODEL_PATH = "/models/";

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
  const file = el<HTMLInputElement>(root, "lab-file");
  const fileStatus = el<HTMLElement>(root, "lab-file-status");
  const text = el<HTMLTextAreaElement>(root, "lab-text");
  const chunksLine = el<HTMLElement>(root, "lab-chunks");
  const question = el<HTMLInputElement>(root, "lab-question");
  const ask = el<HTMLButtonElement>(root, "lab-ask");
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
  const loading = new Set<ModelSpec>();
  let busy = false;
  /** Stage 1's checklist: each model's item, ticked while the model is loaded. */
  const checklist = [
    [el<HTMLElement>(root, "lab-gen-status").closest(".lab-item"), GENERATOR, () => generator],
    [el<HTMLElement>(root, "lab-emb-status").closest(".lab-item"), EMBEDDER, () => embedder],
  ] as const;
  /** Whether both models were loaded at the last ready(): the strip moves on to stage 2 when they first are. */
  let bothLoaded = false;

  const SLIDERS_WAIT = "The sliders wait while the model writes its answers: they would re-embed the chunks on the GPU it's using.";
  /** Each step's controls, brought in line with what's loading, downloading or answering. */
  const syncs: (() => void)[] = [];
  const ready = () => {
    const wait = [...loading].map((s) => `${s.role} (step ${s.step})`);
    const missing = [!generator && !loading.has(GENERATOR) ? GENERATOR : null, !embedder && !loading.has(EMBEDDER) ? EMBEDDER : null].filter((s) => s !== null);
    const why =
      wait.length > 0
        ? `Loading ${wait.join(" and ")}.`
        : missing.length > 0
          ? `Load ${missing.map((s) => `${s.role} (step ${s.step})`).join(" and ")} first.`
          : busy
            ? "Answering: Ask waits until both answers are written."
            : text.value.trim() === ""
              ? "Add some text to ask about (step 2)."
              : question.value.trim() === ""
                ? "Type a question."
                : "";
    ask.disabled = why !== "";
    for (const [item, spec, model] of checklist) item?.classList.toggle("lab-item-done", model() !== null && !loading.has(spec));
    const both = generator !== null && embedder !== null && loading.size === 0;
    root.classList.toggle("lab-ready", both);
    if (both && !bothLoaded) showStage(2);
    bothLoaded = both;
    for (const sync of syncs) sync();
    askHint.textContent = why;
    // Re-chunking mid-answer would re-embed on the GPU the generator is using.
    size.disabled = overlap.disabled = busy;
    if (busy) sliderHint.textContent = SLIDERS_WAIT;
    else if (sliderHint.textContent === SLIDERS_WAIT) updateSliders("overlap");
  };

  // Both models come from the same place on the same terms: stage 1's panel says so once.
  const warning = memoryWarning(runtime.deviceMemory);
  el<HTMLElement>(root, "lab-hub-about").textContent =
    `Your browser fetches ${GENERATOR.hub.repo} and ${EMBEDDER.hub.repo} from ${HUB_HOST}, each at a pinned commit (${GENERATOR.hub.revision.slice(0, 7)} and ${EMBEDDER.hub.revision.slice(0, 7)}) so the files can't change under the Lab. ` +
    `Hugging Face hands the large files to its CDN (hf.co), so it sees your IP address, as with any download. ` +
    `They stay in this browser's storage for this site until you press Remove.` +
    (warning ? ` ${warning}` : "");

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
   * Step 1a or 1b: load the model from a folder the reader picks, or download
   * it from Hugging Face into this browser's storage (store.ts) and load it
   * from there. Both end in the same load: env.fetch answers from the files.
   */
  function modelStep<P>(spec: ModelSpec, other: ModelSpec, id: string, load: (name: string, onProgress: (p: LoadProgress) => void) => Promise<P>, done: (p: P | null) => Promise<void>) {
    const input = el<HTMLInputElement>(root, `lab-${id}-folder`);
    const check = el<HTMLUListElement>(root, `lab-${id}-check`);
    const status = el<HTMLElement>(root, `lab-${id}-status`);
    const progress = el<HTMLProgressElement>(root, `lab-${id}-progress`);
    const dl = el<HTMLButtonElement>(root, `lab-${id}-download`);
    const cancel = el<HTMLButtonElement>(root, `lab-${id}-cancel`);
    const remove = el<HTMLButtonElement>(root, `lab-${id}-remove`);
    const hubStatus = el<HTMLElement>(root, `lab-${id}-hub-status`);
    const hubProgress = el<HTMLProgressElement>(root, `lab-${id}-hub-progress`);
    const tick = ticker(status);
    const weightsPath = spec.files[spec.files.length - 1].path;
    const canStore = store.available();
    let loadedName = "";
    let loadedFromStore = false;
    let offer: HubOffer = hubOffer({ kind: "none" }, spec);
    let downloading: AbortController | null = null;
    /** Whether the model in use came from a download made on this page, rather than one stored on an earlier visit. */
    let downloadedNow = false;
    /** The model, as the usage events name it. */
    const model: Model = spec === GENERATOR ? "generator" : "embedder";
    /** How many of the model's bytes are stored, for the download events. */
    let have = 0;

    const sync = () => {
      const isLoading = loading.has(spec);
      input.disabled = isLoading || downloading !== null;
      dl.hidden = downloading !== null;
      cancel.hidden = downloading === null;
      dl.disabled = !canStore || isLoading || (offer.action === "load" && loadedFromStore);
      remove.hidden = offer.remove === null || downloading !== null;
      remove.disabled = isLoading;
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
      const stored = storedState(spec, joinParts(await store.list(spec)).sizes);
      offer = hubOffer(stored, spec);
      have = stored.kind === "partial" ? stored.have : stored.kind === "complete" ? stored.total : 0;
      if (said !== undefined) setStatus(hubStatus, said, hubStatus.className.includes("lab-bad") ? "lab-bad" : "");
      // Loaded from storage: the load's own line says so, and this one would repeat it.
      else if (loadedFromStore && stored.kind === "complete") setStatus(hubStatus, "");
      // Nothing stored: the panel already says nothing downloads until a button is pressed.
      else setStatus(hubStatus, offer.note ?? (stored.kind === "none" ? "" : "Downloaded earlier, ready to load without the network."), offer.note && stored.kind === "complete" ? "lab-bad" : "");
      sync();
      void showStorage();
    };

    /** The load both sources share: the files go to env.fetch under the model's name, then Transformers.js loads them onto the Lab's device. */
    async function loadFiles(name: string, files: Map<string, Blob>, from: string, source: LoadSource): Promise<boolean> {
      if (loadedName && loadedName !== name) folders.delete(loadedName);
      folders.set(name, files);
      loadedName = name;
      loading.add(spec);
      ready();
      status.className = "lab-status";
      progress.hidden = false;
      progress.value = 0;
      const weights = files.get(weightsPath)!;
      status.textContent = `Reading the weights from ${from}: 0 of ${formatBytes(weights.size)}…`;
      const started = performance.now();
      try {
        await done(null);
        const pipeline = await load(name, (p) => {
          if (!p.file?.endsWith(".onnx")) return;
          if (p.status === "progress" && p.total) {
            progress.max = p.total;
            progress.value = p.loaded ?? 0;
            status.textContent = `Reading the weights from ${from}: ${formatBytes(p.loaded ?? 0)} of ${formatBytes(p.total)}…`;
          } else if (p.status === "done") {
            // No more progress events until the pipeline is ready: ORT builds the session on the GPU.
            progress.removeAttribute("value");
            tick.start("Setting the model up on your GPU…");
          }
        });
        tick.stop();
        await done(pipeline);
        const ms = performance.now() - started;
        usage("model-load", { model, source, ms: Math.round(ms) });
        status.textContent = `Loaded ${spec.role} from ${from} in ${seconds(ms)} s.`;
        status.className = "lab-status lab-good";
        return true;
      } catch (err) {
        tick.stop();
        usage("error", { stage: "load" });
        status.textContent = `Couldn't load ${spec.role}: ${message(err)}`;
        status.className = "lab-status lab-bad";
        console.error(err);
        return false;
      } finally {
        progress.hidden = true;
        loading.delete(spec);
        ready();
      }
    }

    input.addEventListener("change", async () => {
      const list = Array.from(input.files ?? []).map((f): Picked<File> => ({ path: f.webkitRelativePath || f.name, file: f }));
      const got = folderFiles(list);
      if (!got) return;
      const result = checkFolder(spec, got.folder, got.files, other);
      check.replaceChildren();
      line(check, `"${got.folder}": ${got.files.size} files.`);
      for (const c of result.checks) {
        line(check, c.size === null ? `${c.path}: missing (${c.what})` : `${c.path}: ${formatBytes(c.size)} (${c.what})`, c.size === null ? "lab-miss" : "lab-hit");
      }
      if (!result.ok) {
        status.textContent = result.hint ?? "The folder is missing files the model needs.";
        status.className = "lab-status lab-bad";
        return;
      }
      loadedFromStore = false;
      await loadFiles(got.folder, got.files, `your disk ("${got.folder}")`, "folder");
      void refreshHub();
    });

    async function loadStored() {
      try {
        // Left behind if the tab dies mid-load (often for memory): the next visit says so.
        await store.setMarker(spec, LOADING_MARKER, "");
        const files = await store.files(spec);
        loadedFromStore = await loadFiles(spec.folder, files, downloadedNow ? "the download, now in this browser's storage" : "this browser's storage", downloadedNow ? "download" : "storage");
        await store.setMarker(spec, LOADING_MARKER, null);
      } catch (err) {
        // loadFiles counts its own failures; this is the storage failing before or after it.
        usage("error", { stage: "load" });
        setStatus(hubStatus, `Couldn't read the stored model: ${message(err)}`, "lab-bad");
        console.error(err);
      }
      await refreshHub();
    }

    dl.addEventListener("click", async () => {
      if (offer.action === "load") {
        downloadedNow = false;
        return loadStored();
      }
      downloading = new AbortController();
      sync();
      ready();
      hubProgress.hidden = false;
      hubProgress.removeAttribute("value");
      setStatus(hubStatus, `Asking ${HUB_HOST} for ${spec.role}…`);
      usage("download-start", { model, mb: wholeMB(have) });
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
        usage("download-done", { model, mb: wholeMB(modelSize(spec)) });
        setStatus(hubStatus, `Downloaded ${formatBytes(modelSize(spec))} in ${seconds(performance.now() - started)} s. Loading it…`, "lab-good");
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        if (name === "AbortError") usage("download-cancel", { model, mb: wholeMB(have) });
        else usage("error", { stage: "download" });
        const kept = "The finished parts are kept: Resume continues from where it stopped, or Remove frees them.";
        setStatus(
          hubStatus,
          name === "AbortError"
            ? `Download cancelled. ${kept}`
            : name === "QuotaExceededError"
              ? `The browser has no more room for this site's storage. Free some space, or pick the model's folder below. ${kept}`
              : `The download stopped: ${message(err)}. ${kept}`,
          "lab-bad",
        );
        if (name !== "AbortError") console.error(err);
      } finally {
        downloading = null;
        hubProgress.hidden = true;
      }
      await refreshHub(hubStatus.textContent ?? undefined);
      if (ok) await loadStored();
    });

    cancel.addEventListener("click", () => downloading?.abort());

    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        await store.remove(spec);
        usage("model-remove", { model });
        const inUse = loadedFromStore ? " The model already loaded stays in use until you reload the page." : "";
        loadedFromStore = false;
        await refreshHub(`Removed: this browser no longer stores ${spec.role}.${inUse}`);
      } catch (err) {
        setStatus(hubStatus, `Couldn't remove it: ${message(err)}`, "lab-bad");
        sync();
      }
    });

    input.disabled = false;
    void refreshHub();
  }

  modelStep(
    GENERATOR,
    EMBEDDER,
    "gen",
    (name, onProgress) => runtime.loadGenerator(name, device, onProgress),
    async (p) => {
      await generator?.dispose();
      generator = p;
      // A different model would answer differently.
      aloneLast = null;
    },
  );
  modelStep(
    EMBEDDER,
    GENERATOR,
    "emb",
    (name, onProgress) => runtime.loadEmbedder(name, device, onProgress),
    async (p) => {
      await embedder?.dispose();
      embedder = p;
      // New weights, new vectors: the old embeddings and question don't apply.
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
  let lastQuestion: { text: string; vector: Float32Array } | null = null;
  /** The embedder runs one call at a time: the map's run and Ask's question take turns. */
  let embedQueue: Promise<unknown> = Promise.resolve();
  let mapTimer = 0;
  const options = () => ({ size: Number(size.value), overlap: Number(overlap.value) });

  const describeChunks = () => {
    const { size: n, overlap: o } = options();
    const paragraphs = new Set(chunks.map((c) => c.paragraph)).size;
    const cut = chunks.length - paragraphs;
    chunksLine.textContent =
      chunks.length === 0
        ? "No text yet."
        : `${chunks.length} chunk${chunks.length === 1 ? "" : "s"} from ${paragraphs} paragraph${paragraphs === 1 ? "" : "s"}: a paragraph of up to ${n} words is one chunk, a longer one is cut into ${n}-word chunks overlapping by ${o}` +
          (cut > 0 ? ` (${cut} more chunk${cut === 1 ? "" : "s"} than paragraphs).` : `. Every paragraph here fits in one chunk; lower the size to cut them.`);
  };

  const rechunk = () => {
    chunks = chunkText(text.value, options());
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
      const vs = await embed(cs.slice(i, i + 16).map((c) => c.text));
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

  function clearMap(why: string) {
    lastDraw = null;
    map.replaceChildren();
    mapStatus.textContent = why;
  }

  function drawMap(cs: Chunk[], vectors: Float32Array[], all: Ranked[] | null, q: Float32Array | null, resized = false) {
    if (cs.length < 3) {
      clearMap(`A map needs at least 3 chunks; this text has ${cs.length}. The scores below still work.`);
      return;
    }
    const started = performance.now();
    const fit = pca(vectors);
    const qPoint = q ? project(fit, q) : null;
    const ms = performance.now() - started;
    // One user unit per CSS pixel, so the labels keep their size from a phone to a desktop.
    const W = Math.max(280, Math.round(map.getBoundingClientRect().width || 400));
    const H = Math.round(W * 0.7);
    map.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const to = plotScale(qPoint ? [...fit.points, qPoint] : fit.points, { width: W, height: H, pad: 22 });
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
    for (const i of order) {
      const c = cs[i];
      const [x, y] = to(fit.points[i]);
      const g = svg("g", {}, map, top.has(i) ? "lab-pt lab-pt-top" : "lab-pt");
      const score = scores.get(i);
      svg("title", {}, g).textContent = `chunk ${i + 1} (¶${c.paragraph + 1})${score === undefined ? "" : `, score ${formatScore(score)}`}: ${snippet(c.text)}`;
      svg("circle", { cx: x, cy: y, r: top.has(i) ? 6 : 4 }, g);
    }
    // Font sizes match style.css; a monospace glyph is about 0.62 of its size wide.
    const labels: { at: [number, number]; text: string; cls: string; size: number }[] = [];
    for (const r of all?.slice(0, TOP_K) ?? []) labels.push({ at: to(fit.points[r.index]), text: `${r.index + 1} · ${formatScore(r.score)}`, cls: "lab-map-label lab-map-label-top", size: 12 });
    if (qPoint) {
      const [qx, qy] = to(qPoint);
      const g = svg("g", {}, map);
      svg("title", {}, g).textContent = `the question: ${lastQuestion?.text ?? ""}`;
      svg("path", { d: `M${qx} ${qy - 8}l8 8l-8 8l-8 -8z` }, g, "lab-map-q");
      labels.push({ at: [qx, qy], text: "Q", cls: "lab-map-qlabel", size: 12 });
    }
    if (cs.length <= LABEL_ALL) for (const i of order) if (!top.has(i)) labels.push({ at: to(fit.points[i]), text: String(i + 1), cls: "lab-map-label", size: 11 });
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

  /** Text pasted or typed counts as a document once the reader stops for a second, as the map waits. */
  let pasteTimer = 0;
  text.addEventListener("input", () => {
    fileStatus.textContent = "";
    rechunk();
    if (embedder && chunks.length > 0) embedText.textContent = "Embedding when you stop typing…";
    scheduleMap(1000);
    window.clearTimeout(pasteTimer);
    pasteTimer = window.setTimeout(() => {
      if (chunks.length > 0) usage("document", { source: "paste", chunks: chunks.length });
    }, 1000);
  });
  question.addEventListener("input", ready);
  // Enter in the question asks, as a form would; not a <form>, since the CSP has form-action 'none'.
  question.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    if (!ask.disabled) ask.click();
  });
  sample.addEventListener("click", () => {
    text.value = SAMPLE;
    window.clearTimeout(pasteTimer);
    fileStatus.textContent = `Using the ${SAMPLE_NAME}. Try "Who was the first keeper of the Harbor Point lighthouse, and how long did she keep the light?" Name the lighthouse: the model alone has no other way to know which one you mean. For retrieval by meaning, try "When did the storm wreck the boat shed?"`;
    rechunk();
    usage("document", { source: "sample", chunks: chunks.length });
    scheduleMap(0);
  });
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    if (!f) return;
    if (!isTextFile(f.name)) {
      fileStatus.textContent = `"${f.name}" isn't a .txt or .md file, so the Lab didn't read it.`;
      return;
    }
    text.value = await f.text();
    window.clearTimeout(pasteTimer);
    fileStatus.textContent = `Read "${f.name}", ${formatBytes(f.size)}, from your disk.`;
    rechunk();
    usage("document", { source: "file", chunks: chunks.length });
    scheduleMap(0);
  });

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
    for (const r of top) line(retrieved, `${formatScore(r.score)}  chunk ${r.index + 1} (¶${r.paragraph + 1}): ${r.text}`);
    for (const r of all) line(ranked, `${formatScore(r.score)}  chunk ${r.index + 1} (¶${r.paragraph + 1}): ${r.text}`, top.includes(r) ? "lab-top" : undefined);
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
      const [q] = await embed([qText]);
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
  // A reload can bring back the sliders' and the text's last values: start from what's on the page.
  updateSliders("overlap");
  rechunk();
  ready();
}
