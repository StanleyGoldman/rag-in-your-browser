// The RAG in your browser Lab, milestone 1: check WebGPU, load Qwen3 0.6B
// from a folder the reader picks, retrieve paragraphs by keyword overlap,
// show the assembled prompt and stream the answer. Bundled with the vendored
// Transformers.js by layouts/lab/page.html (js.Build, ESM). The page's
// markup is that template's; this file only fills it in.

import { env, pipeline, TextStreamer, type ProgressInfo, type TextGenerationPipeline } from "../vendor/transformers.web.js";
import { deviceDescriptor, pickAdapter, type GPU } from "./gpu";
import { buildMessages, checkFolder, folderFiles, formatBytes, modelPath, retrieve, tokensPerSecond, type Picked } from "./logic";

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

export async function mount(root: HTMLElement): Promise<void> {
  const gpuStatus = el<HTMLElement>(root, "lab-gpu-status");
  const gpuTried = el<HTMLElement>(root, "lab-gpu-tried");
  const folder = el<HTMLInputElement>(root, "lab-folder");
  const folderCheck = el<HTMLUListElement>(root, "lab-folder-check");
  const modelStatus = el<HTMLElement>(root, "lab-model-status");
  const progress = el<HTMLProgressElement>(root, "lab-model-progress");
  const requests = el<HTMLOListElement>(root, "lab-requests");
  const text = el<HTMLTextAreaElement>(root, "lab-text");
  const question = el<HTMLInputElement>(root, "lab-question");
  const ask = el<HTMLButtonElement>(root, "lab-ask");
  const askHint = el<HTMLElement>(root, "lab-ask-hint");
  const retrieved = el<HTMLOListElement>(root, "lab-retrieved");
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
    modelStatus.textContent = "";
    askHint.textContent = "";
    return;
  }
  let device: unknown;
  try {
    device = await picked.adapter.requestDevice!(deviceDescriptor(picked.adapter));
  } catch (err) {
    gpuStatus.textContent = `The GPU wouldn't open: ${err instanceof Error ? err.message : String(err)}`;
    gpuStatus.classList.add("lab-bad");
    root.classList.add("lab-stopped");
    return;
  }
  gpuStatus.textContent = `WebGPU is ready, on the ${picked.preference} GPU.`;
  gpuStatus.classList.add("lab-good");
  folder.disabled = false;

  // ---- the runtime: WASM from this page, models from the picked folder only ----
  const wasm = root.dataset.ortWasm;
  const mjs = root.dataset.ortMjs;
  if (wasm && mjs) env.backends.onnx.wasm!.wasmPaths = { wasm, mjs };
  env.useWasmCache = false; // it would turn the factory into a blob: URL
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = false;
  env.localModelPath = LOCAL_MODEL_PATH;

  let files = new Map<string, File>();
  let name = "";
  const networkFetch = globalThis.fetch.bind(globalThis);
  env.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = modelPath(url, LOCAL_MODEL_PATH, name);
    if (path === null) {
      line(requests, `${url} → not a model file; passed to the network`, "lab-net");
      return networkFetch(input, init);
    }
    const file = files.get(path);
    if (!file) {
      line(requests, `${url} → 404, not in the folder`, "lab-miss");
      return new Response(null, { status: 404, statusText: "Not in the picked folder" });
    }
    line(requests, `${url} → ${path}, ${formatBytes(file.size)}`, "lab-hit");
    return new Response(file, { headers: { "content-length": String(file.size) } });
  };

  // Everything else the page loads from here on (ORT's .wasm and its factory) is a network request; list those too.
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) line(requests, `${e.name} → network, ${formatBytes((e as PerformanceResourceTiming).encodedBodySize)}`, "lab-net");
  }).observe({ type: "resource" });

  let generator: TextGenerationPipeline | null = null;
  let busy = false;
  let loading = false;
  const ready = () => {
    const why = loading
      ? "The model is loading (step 2)."
      : !generator
        ? "Load the model first (step 2)."
        : busy
          ? "Answering…"
          : text.value.trim() === ""
            ? "Paste some text to ask about."
            : question.value.trim() === ""
              ? "Type a question."
              : "";
    ask.disabled = why !== "";
    askHint.textContent = why;
  };

  /** A status line that counts the seconds while a step gives no other sign of life. */
  let ticker = 0;
  const tick = (target: HTMLElement, label: string) => {
    window.clearInterval(ticker);
    const from = performance.now();
    const show = () => {
      target.textContent = `${label} ${((performance.now() - from) / 1000).toFixed(0)} s`;
    };
    show();
    ticker = window.setInterval(show, 500);
  };
  const stopTick = () => window.clearInterval(ticker);
  text.addEventListener("input", ready);
  question.addEventListener("input", ready);

  folder.addEventListener("change", async () => {
    const list = Array.from(folder.files ?? []).map((f): Picked<File> => ({ path: f.webkitRelativePath || f.name, file: f }));
    const got = folderFiles(list);
    if (!got) return;
    const check = checkFolder(got.folder, got.files);
    folderCheck.replaceChildren();
    line(folderCheck, `"${got.folder}": ${got.files.size} files.`);
    for (const c of check.checks) {
      line(folderCheck, c.size === null ? `${c.path}: missing (${c.what})` : `${c.path}: ${formatBytes(c.size)} (${c.what})`, c.size === null ? "lab-miss" : "lab-hit");
    }
    if (!check.ok) {
      modelStatus.textContent = check.hint ?? "The folder is missing files the model needs.";
      modelStatus.className = "lab-status lab-bad";
      return;
    }
    files = got.files;
    name = got.folder;
    folder.disabled = true;
    loading = true;
    ready();
    requests.replaceChildren();
    modelStatus.className = "lab-status";
    progress.hidden = false;
    progress.value = 0;
    const weights = files.get("onnx/model_q4f16.onnx")!;
    modelStatus.textContent = `Reading the weights from your disk: 0 of ${formatBytes(weights.size)}…`;
    const started = performance.now();
    try {
      await generator?.dispose();
      generator = null;
      generator = await pipeline("text-generation", name, {
        device: "webgpu",
        dtype: "q4f16",
        // ORT's own pick could be a GPU without shader-f16; this is the device on the adapter the Lab chose.
        session_options: { executionProviders: [{ name: "webgpu", device }] },
        progress_callback: (p: ProgressInfo) => {
          if (!p.file?.endsWith(".onnx")) return;
          if (p.status === "progress" && p.total) {
            progress.max = p.total;
            progress.value = p.loaded ?? 0;
            modelStatus.textContent = `Reading the weights from your disk: ${formatBytes(p.loaded ?? 0)} of ${formatBytes(p.total)}…`;
          } else if (p.status === "done") {
            // No more progress events until the pipeline is ready: ORT builds the session on the GPU.
            progress.removeAttribute("value");
            tick(modelStatus, "Setting the model up on your GPU…");
          }
        },
      });
      stopTick();
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      modelStatus.textContent = `Loaded "${name}" in ${seconds} s. Go on to step 3.`;
      modelStatus.className = "lab-status lab-good";
    } catch (err) {
      stopTick();
      modelStatus.textContent = `Couldn't load the model: ${err instanceof Error ? err.message : String(err)}`;
      modelStatus.className = "lab-status lab-bad";
      console.error(err);
    } finally {
      progress.hidden = true;
      folder.disabled = false;
      loading = false;
      ready();
    }
  });

  let firstAnswer = true;
  ask.addEventListener("click", async () => {
    if (!generator) return;
    busy = true;
    ready();
    const top = retrieve(text.value, question.value);
    retrieved.replaceChildren();
    if (top.length === 0) line(retrieved, "No paragraph shares a word of 3 letters or more with the question.");
    for (const s of top) line(retrieved, `¶${s.index + 1}, ${s.score} shared (${s.shared.join(", ")}): ${s.text}`);

    const messages = buildMessages(
      top.map((s) => s.text),
      question.value,
    );
    // The same call, with the same options, that the pipeline makes from these messages.
    const options = { enable_thinking: false };
    prompt.textContent = generator.tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true, ...options });

    answer.textContent = "";
    tick(speed, firstAnswer ? "Reading the prompt (the first answer takes longest while the GPU compiles its shaders)…" : "Reading the prompt…");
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
          stopTick();
          speed.textContent = "Writing the answer…";
        }
      },
    });
    const started = performance.now();
    try {
      await generator(messages, { max_new_tokens: 256, do_sample: false, streamer, tokenizer_encode_kwargs: options });
      stopTick();
      firstAnswer = false;
      const end = performance.now();
      const decode = tokens > 1 ? tokensPerSecond(tokens - 1, end - first) : 0;
      speed.textContent = `${tokens} tokens in ${((end - started) / 1000).toFixed(1)} s: ${decode} tok/s after the first token, which took ${((first - started) / 1000).toFixed(1)} s.`;
    } catch (err) {
      stopTick();
      speed.textContent = `Generation failed: ${err instanceof Error ? err.message : String(err)}`;
      console.error(err);
    } finally {
      busy = false;
      ready();
    }
  });
}

const root = document.getElementById("lab");
if (root) void mount(root);
