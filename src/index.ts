// The RAG in your browser Lab: check WebGPU, load two models from folders
// the reader picks (Qwen3 0.6B writes, all-MiniLM-L6-v2 embeds), cut the
// text into chunks, embed them and the question, retrieve the closest
// chunks by cosine, show the assembled prompt and stream the answer. Both
// models run on the one GPUDevice the Lab opens. Bundled with the vendored
// Transformers.js by layouts/lab/page.html (js.Build, ESM). The page's
// markup is that template's; this file only fills it in.

import { env, pipeline, TextStreamer, type FeatureExtractionPipeline, type ProgressInfo, type TextGenerationPipeline } from "../vendor/transformers.web.js";
import { deviceDescriptor, pickAdapter, type GPU } from "./gpu";
import {
  buildMessages,
  checkFolder,
  CHUNK_DEFAULTS,
  chunkText,
  EMBEDDER,
  folderFiles,
  formatBytes,
  formatScore,
  GENERATOR,
  isTextFile,
  modelPath,
  rank,
  rows,
  TOP_K,
  tokensPerSecond,
  type Chunk,
  type ModelSpec,
  type Picked,
} from "./logic";
import { SAMPLE, SAMPLE_NAME } from "./sample";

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

export async function mount(root: HTMLElement): Promise<void> {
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

  root.classList.add("lab-running");

  // ---- WebGPU, or stop ----
  const picked = await pickAdapter((navigator as Navigator & { gpu?: GPU }).gpu);
  for (const t of picked.tried) line(gpuTried, t);
  if (!picked.ok) {
    gpuStatus.textContent =
      picked.reason === "no-webgpu"
        ? "This browser has no WebGPU, so the Lab can't run here. Try a current Chrome or Edge on a desktop, or Firefox with WebGPU turned on. There is no slower fallback."
        : picked.reason === "no-adapter"
          ? "WebGPU is here, but the browser gave the Lab no GPU to use (it may be blocklisted or turned off). The Lab can't run here."
          : "WebGPU is here, but no GPU it offers can run this model: it needs a real GPU with the shader-f16 feature. The Lab can't run here.";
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
    gpuStatus.textContent = `The GPU wouldn't open: ${message(err)}`;
    gpuStatus.classList.add("lab-bad");
    root.classList.add("lab-stopped");
    return;
  }
  gpuStatus.textContent = `WebGPU is ready, on the ${picked.preference} GPU.`;
  gpuStatus.classList.add("lab-good");
  // Both models get this device: ORT's own pick could be a GPU without shader-f16.
  const session_options = { executionProviders: [{ name: "webgpu" as const, device }] };

  // ---- the runtime: WASM from this page, models from the picked folders only ----
  const wasm = root.dataset.ortWasm;
  const mjs = root.dataset.ortMjs;
  if (wasm && mjs) env.backends.onnx.wasm!.wasmPaths = { wasm, mjs };
  env.useWasmCache = false; // it would turn the factory into a blob: URL
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = false;
  env.localModelPath = LOCAL_MODEL_PATH;

  /** Each picked folder's files, by folder name: Transformers.js asks for /models/<folder>/<file>. */
  const folders = new Map<string, Map<string, File>>();
  const networkFetch = globalThis.fetch.bind(globalThis);
  env.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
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
    return networkFetch(input, init);
  };

  // Everything else the page loads from here on (ORT's .wasm and its factory) is a network request; list those too.
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) line(requests, `${e.name} → network, ${formatBytes((e as PerformanceResourceTiming).encodedBodySize)}`, "lab-net");
  }).observe({ type: "resource" });

  let generator: TextGenerationPipeline | null = null;
  let embedder: FeatureExtractionPipeline | null = null;
  const loading = new Set<ModelSpec>();
  let busy = false;

  const ready = () => {
    const wait = [...loading].map((s) => `${s.role} (step ${s.step})`);
    const missing = [!generator && !loading.has(GENERATOR) ? GENERATOR : null, !embedder && !loading.has(EMBEDDER) ? EMBEDDER : null].filter((s) => s !== null);
    const why =
      wait.length > 0
        ? `Loading ${wait.join(" and ")}.`
        : missing.length > 0
          ? `Load ${missing.map((s) => `${s.role} (step ${s.step})`).join(" and ")} first.`
          : busy
            ? "Answering…"
            : text.value.trim() === ""
              ? "Add some text to ask about (step 3)."
              : question.value.trim() === ""
                ? "Type a question."
                : "";
    ask.disabled = why !== "";
    askHint.textContent = why;
  };

  /** Step 2a or 2b: check the picked folder, then load its model on the Lab's device. */
  function modelStep<P>(spec: ModelSpec, other: ModelSpec, id: string, load: (name: string, onProgress: (p: ProgressInfo) => void) => Promise<P>, done: (p: P | null) => Promise<void>) {
    const input = el<HTMLInputElement>(root, `lab-${id}-folder`);
    const check = el<HTMLUListElement>(root, `lab-${id}-check`);
    const status = el<HTMLElement>(root, `lab-${id}-status`);
    const progress = el<HTMLProgressElement>(root, `lab-${id}-progress`);
    const tick = ticker(status);
    const weightsPath = spec.files[spec.files.length - 1].path;
    let loadedName = "";
    input.disabled = false;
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
      if (loadedName && loadedName !== got.folder) folders.delete(loadedName);
      folders.set(got.folder, got.files);
      loadedName = got.folder;
      input.disabled = true;
      loading.add(spec);
      ready();
      status.className = "lab-status";
      progress.hidden = false;
      progress.value = 0;
      const weights = got.files.get(weightsPath)!;
      status.textContent = `Reading the weights from your disk: 0 of ${formatBytes(weights.size)}…`;
      const started = performance.now();
      try {
        await done(null);
        const model = await load(got.folder, (p) => {
          if (!p.file?.endsWith(".onnx")) return;
          if (p.status === "progress" && p.total) {
            progress.max = p.total;
            progress.value = p.loaded ?? 0;
            status.textContent = `Reading the weights from your disk: ${formatBytes(p.loaded ?? 0)} of ${formatBytes(p.total)}…`;
          } else if (p.status === "done") {
            // No more progress events until the pipeline is ready: ORT builds the session on the GPU.
            progress.removeAttribute("value");
            tick.start("Setting the model up on your GPU…");
          }
        });
        tick.stop();
        await done(model);
        status.textContent = `Loaded ${spec.role}, "${got.folder}", in ${seconds(performance.now() - started)} s.`;
        status.className = "lab-status lab-good";
      } catch (err) {
        tick.stop();
        status.textContent = `Couldn't load ${spec.role}: ${message(err)}`;
        status.className = "lab-status lab-bad";
        console.error(err);
      } finally {
        progress.hidden = true;
        input.disabled = false;
        loading.delete(spec);
        ready();
      }
    });
  }

  modelStep(
    GENERATOR,
    EMBEDDER,
    "gen",
    (name, progress_callback) => pipeline("text-generation", name, { device: "webgpu", dtype: "q4f16", session_options, progress_callback }),
    async (p) => {
      await generator?.dispose();
      generator = p;
    },
  );
  modelStep(
    EMBEDDER,
    GENERATOR,
    "emb",
    (name, progress_callback) => pipeline("feature-extraction", name, { device: "webgpu", dtype: "fp32", session_options, progress_callback }),
    async (p) => {
      await embedder?.dispose();
      embedder = p;
      embedded = null;
    },
  );

  // ---- the text: chunked as it changes, embedded on the first question about it ----
  let chunks: Chunk[] = [];
  /** The current chunks' embeddings, or null until the next Ask computes them. */
  let embedded: Float32Array[] | null = null;
  const rechunk = () => {
    chunks = chunkText(text.value, CHUNK_DEFAULTS);
    embedded = null;
    const paragraphs = new Set(chunks.map((c) => c.paragraph)).size;
    chunksLine.textContent =
      chunks.length === 0
        ? "No text yet."
        : `${chunks.length} chunk${chunks.length === 1 ? "" : "s"} from ${paragraphs} paragraph${paragraphs === 1 ? "" : "s"}: a paragraph of up to ${CHUNK_DEFAULTS.size} words is one chunk, a longer one is cut into ${CHUNK_DEFAULTS.size}-word chunks overlapping by ${CHUNK_DEFAULTS.overlap}.`;
    ready();
  };
  text.addEventListener("input", () => {
    fileStatus.textContent = "";
    rechunk();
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
    fileStatus.textContent = `Using the ${SAMPLE_NAME}. Try "When did the storm wreck the boat shed?"`;
    rechunk();
  });
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    if (!f) return;
    if (!isTextFile(f.name)) {
      fileStatus.textContent = `"${f.name}" isn't a .txt or .md file, so the Lab didn't read it.`;
      return;
    }
    text.value = await f.text();
    fileStatus.textContent = `Read "${f.name}", ${formatBytes(f.size)}, from your disk.`;
    rechunk();
  });

  /** Embeddings of texts, mean-pooled and normalized, in batches so the status line moves on a long text. */
  async function embed(texts: string[], onBatch?: (done: number) => void): Promise<Float32Array[]> {
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += 16) {
      const t = await embedder!(texts.slice(i, i + 16), { pooling: "mean", normalize: true });
      out.push(...rows(t.data, t.dims[t.dims.length - 1]));
      onBatch?.(out.length);
    }
    return out;
  }

  let firstAnswer = true;
  const tick = ticker(speed);
  ask.addEventListener("click", async () => {
    if (!generator || !embedder) return;
    busy = true;
    ready();
    retrieved.replaceChildren();
    ranked.replaceChildren();
    prompt.textContent = "";
    answer.textContent = "";
    speed.textContent = "";
    try {
      // The text can change while this runs; rank what was embedded, and keep it only if it's still current.
      const cs = chunks;
      let vectors = embedded;
      let note: string;
      if (!vectors) {
        const started = performance.now();
        embedStatus.textContent = `Embedding the text: 0 of ${cs.length} chunks…`;
        vectors = await embed(
          cs.map((c) => c.text),
          (n) => (embedStatus.textContent = `Embedding the text: ${n} of ${cs.length} chunks…`),
        );
        if (chunks === cs) embedded = vectors;
        const ms = performance.now() - started;
        note = `Embedded ${cs.length} chunk${cs.length === 1 ? "" : "s"} in ${seconds(ms)} s (${(cs.length / (ms / 1000)).toFixed(0)} a second). `;
      } else {
        note = `The ${cs.length} chunks were already embedded. `;
      }
      const qStarted = performance.now();
      const [q] = await embed([question.value.trim()]);
      embedStatus.textContent = `${note}The question took ${(performance.now() - qStarted).toFixed(0)} ms.`;

      const all = rank(cs, vectors, q);
      const top = all.slice(0, TOP_K);
      for (const r of top) line(retrieved, `${formatScore(r.score)}  chunk ${r.index + 1} (¶${r.paragraph + 1}): ${r.text}`);
      for (const r of all) line(ranked, `${formatScore(r.score)}  chunk ${r.index + 1} (¶${r.paragraph + 1}): ${r.text}`, top.includes(r) ? "lab-top" : undefined);

      const messages = buildMessages(
        top.map((r) => r.text),
        question.value,
      );
      // The same call, with the same options, that the pipeline makes from these messages.
      const options = { enable_thinking: false };
      prompt.textContent = generator.tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true, ...options });

      tick.start(firstAnswer ? "Reading the prompt (the first answer takes longest while the GPU compiles its shaders)…" : "Reading the prompt…");
      let tokens = 0;
      let first = 0;
      const streamer = new TextStreamer(generator.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (t) => {
          answer.textContent += t;
        },
        token_callback_function: () => {
          if (tokens++ === 0) {
            first = performance.now();
            tick.stop();
            speed.textContent = "Writing the answer…";
          }
        },
      });
      const started = performance.now();
      await generator(messages, { max_new_tokens: 256, do_sample: false, streamer, tokenizer_encode_kwargs: options });
      tick.stop();
      firstAnswer = false;
      const end = performance.now();
      const decode = tokens > 1 ? tokensPerSecond(tokens - 1, end - first) : 0;
      speed.textContent = `${tokens} tokens in ${seconds(end - started)} s: ${decode} tok/s after the first token, which took ${seconds(first - started)} s.`;
    } catch (err) {
      tick.stop();
      speed.textContent = `Failed: ${message(err)}`;
      console.error(err);
    } finally {
      busy = false;
      ready();
    }
  });
  ready();
}

const root = document.getElementById("lab");
if (root) void mount(root);
