// Mounting the Lab with a fake runtime: no GPU, no network, no real storage.
// The tests read only what mount() draws and what it hands the runtime.
import { afterEach, expect, test, vi } from "vitest";
import type { Adapter } from "./gpu";
import { mount } from "./lab";
import { COMPLETE_MARKER, GENERATOR, PART_SIZE, partPath, type ModelSpec } from "./logic";
import type { Generator, Runtime, Settings } from "./runtime";

const F16: Adapter = { features: new Set(["shader-f16"]), requestDevice: async () => ({}) };

/** A runtime with a GPU that fits, an empty store whose download fills it at once, and models that load straight away. */
function fakeRuntime(over: Partial<Runtime> = {}) {
  const configured: Settings[] = [];
  const stored = new Map<ModelSpec, Map<string, number>>();
  const loaded: string[] = [];
  const generator: Generator = { promptText: () => "", countTokens: () => 0, generate: async () => {}, dispose: async () => {} };
  const runtime: Runtime = {
    gpu: { requestAdapter: async () => F16 },
    deviceMemory: undefined,
    storageEstimate: async () => ({ usage: 0, quota: 10 * 2 ** 30 }),
    configure: (s) => void configured.push(s),
    loadGenerator: async (name) => (loaded.push(name), generator),
    loadEmbedder: async (name) => (loaded.push(name), { embed: async (ts) => ts.map(() => new Float32Array(3)), dispose: async () => {} }),
    store: {
      available: () => true,
      list: async (spec) => new Map(stored.get(spec)),
      files: async (spec) => new Map(spec.files.map((f) => [f.path, new Blob([])])),
      setMarker: async () => {},
      remove: async (spec) => void stored.delete(spec),
      // Stores every file as its parts, then the complete marker, as store.ts lays them out.
      download: async (spec, _signal, onProgress) => {
        const entries = new Map<string, number>();
        for (const f of spec.files) for (let i = 0; i * PART_SIZE < f.size; i++) entries.set(partPath(f.path, i), Math.min(PART_SIZE, f.size - i * PART_SIZE));
        entries.set(COMPLETE_MARKER, 1);
        stored.set(spec, entries);
        onProgress({ path: spec.files[0].path, host: "huggingface.co", done: 1, total: 2, bytesPerSecond: 0 });
      },
    },
    fetch: async () => new Response(null, { status: 404 }),
    watchResources: () => {},
    ...over,
  };
  return { runtime, configured, loaded };
}

let root: HTMLElement;
async function mounted(runtime: Runtime): Promise<HTMLElement> {
  root = document.createElement("div");
  document.body.append(root);
  await mount(root, runtime);
  return root;
}

afterEach(() => root?.remove());

const text = (e: Element) => (e.textContent ?? "").replace(/\s+/g, " ");
const button = (r: HTMLElement, label: RegExp) => {
  const found = [...r.querySelectorAll("button")].filter((b) => label.test(b.textContent ?? ""));
  expect(found.length, `buttons matching ${label}`).toBeGreaterThan(0);
  return found;
};

test("the Lab draws every stage and the help that lived in the blog's page", async () => {
  const r = await mounted(fakeRuntime().runtime);
  expect([...r.querySelectorAll("h2")].map(text)).toEqual(["1. Your GPU", "2. The models", "3. Your text", "4. Ask"]);
  const all = text(r);
  // The desktop and phone note.
  expect(all).toContain("Best on a desktop");
  expect(all).toContain("about 670 MB in all");
  // How to turn WebGPU on, with the Linux flags.
  expect(all).toContain("chrome://flags");
  expect(all).toContain("#enable-unsafe-webgpu");
  expect(all).toContain("#enable-vulkan");
  expect(all).toContain("dom.webgpu.enabled");
  // The model instructions, with the hf commands for readers who use the CLI.
  expect(all).toContain('hf download onnx-community/Qwen3-0.6B-ONNX --include "*.json" --include "onnx/model_q4f16*" --local-dir ~/Downloads/qwen3-0.6b');
  expect(all).toContain('hf download Xenova/all-MiniLM-L6-v2 --include "*.json" --include "onnx/model.onnx" --local-dir ~/Downloads/all-minilm-l6-v2');
  // The rest of the stages: input, chunking, the map, the ranked chunks and both answers.
  button(r, /^Use the sample$/);
  expect(r.querySelector("textarea")).not.toBeNull();
  expect([...r.querySelectorAll("input[type=range]")]).toHaveLength(2);
  expect(r.querySelector("svg")).not.toBeNull();
  expect(all).toContain("Every chunk, by score");
  expect(all).toContain("With retrieval (RAG)");
  expect(all).toContain("The model alone, no retrieval");
  expect(text(r.querySelector(".lab-step")!)).toContain("WebGPU is ready");
  // The release, small at the foot (src/version.ts; "dev" unstamped).
  expect(text(r.lastElementChild!)).toBe("Lab version dev");
});

test("the drawn Lab has no inline styles and loads nothing by URL", async () => {
  // tools/check-dist.mjs never sees this markup: it's built by script. The CSP has no 'unsafe-inline' for styles.
  const r = await mounted(fakeRuntime().runtime);
  expect(r.querySelectorAll("style, [style]")).toHaveLength(0);
  expect(r.querySelectorAll("[src], [srcset], link")).toHaveLength(0);
});

test("the drawn Lab uses only its own classes, none of the host page's", async () => {
  // lab.css styles lab-* classes only, so a host needs no .btn, .mono or the like.
  const r = await mounted(fakeRuntime().runtime);
  const classes = new Set([r, ...r.querySelectorAll("*")].flatMap((e) => [...e.classList]));
  expect(classes.size).toBeGreaterThan(10);
  expect([...classes].filter((c) => c !== "lab" && !c.startsWith("lab-"))).toEqual([]);
});

test("each model step offers the Hugging Face download first and picking a folder second, collapsed", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await vi.waitFor(() => expect(button(r, /^Download from Hugging Face \(huggingface\.co, /)).toHaveLength(2));
  const downloads = button(r, /^Download from Hugging Face/);
  expect(downloads.map(text)).toEqual(["Download from Hugging Face (huggingface.co, 578.9 MB)", "Download from Hugging Face (huggingface.co, 91.1 MB)"]);
  const folders = [...r.querySelectorAll<HTMLInputElement>("input[type=file][webkitdirectory]")];
  expect(folders).toHaveLength(2);
  for (const [i, folder] of folders.entries()) {
    // The download comes before the folder picker, which sits in a closed <details> for readers who already have the files.
    expect(downloads[i].compareDocumentPosition(folder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const details = folder.closest("details");
    expect(details).not.toBeNull();
    expect(details!.open).toBe(false);
    expect(text(details!.querySelector("summary")!)).toMatch(/already have/i);
  }
  // The hf commands are behind the folder path too.
  for (const code of [...r.querySelectorAll("code")].filter((c) => text(c).startsWith("hf download"))) expect(code.closest("details")?.open).toBe(false);
  // And the download is named as the recommended way.
  expect(text(r.querySelectorAll(".lab-step")[1])).toMatch(/recommended/i);
});

test("ONNX Runtime's files come from beside the Lab's script, with the WASM cache off", async () => {
  const { runtime, configured } = fakeRuntime();
  await mounted(runtime);
  expect(configured).toHaveLength(1);
  const lab = new URL("./lab.ts", import.meta.url);
  expect(configured[0]).toMatchObject({
    wasmPaths: {
      wasm: new URL("ort/ort-wasm-simd-threaded.asyncify.wasm", lab).href,
      mjs: new URL("ort/ort-wasm-simd-threaded.asyncify.js", lab).href,
    },
    useWasmCache: false,
    allowRemoteModels: false,
  });
});

test("a browser without WebGPU gets the message, the open help and nothing loaded", async () => {
  const { runtime, configured } = fakeRuntime({ gpu: undefined });
  const r = await mounted(runtime);
  expect(text(r)).toContain("This browser has no WebGPU, so the Lab can't run here.");
  expect(r.querySelector<HTMLDetailsElement>("details.lab-help")!.open).toBe(true);
  expect(configured).toHaveLength(0);
});

test("pressing Download stores the generator and loads it from the browser's storage", async () => {
  const { runtime, loaded } = fakeRuntime();
  const r = await mounted(runtime);
  await vi.waitFor(() => expect(button(r, /^Download from Hugging Face \(huggingface\.co, 578/)).toHaveLength(1));
  button(r, /^Download from Hugging Face \(huggingface\.co, 578/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Downloaded from Hugging Face and loaded."));
  expect(loaded).toEqual([GENERATOR.folder]);
  expect(text(r)).toContain("Loaded the generator from this browser's storage");
});
