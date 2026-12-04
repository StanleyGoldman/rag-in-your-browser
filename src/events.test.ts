// The usage events (docs/events.md), through mount() with the fake runtime:
// each one's name and fields, version included, and the privacy rule that
// nothing the reader typed or picked reaches an event.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { F16, fakeRuntime } from "./fake-runtime";
import { mount } from "./lab";
import { EMBEDDER } from "./logic";
import type { Runtime } from "./runtime";
import { TEST_GISTS } from "./test-gists";

type Usage = { name: string; data: Record<string, unknown> };
let events: Usage[] = [];
const listen = (e: Event) => void events.push((e as CustomEvent<Usage>).detail);
let root: HTMLElement;

beforeEach(() => {
  events = [];
  window.addEventListener("rag-in-your-browser:usage", listen);
});
afterEach(() => {
  window.removeEventListener("rag-in-your-browser:usage", listen);
  root?.remove();
  localStorage.clear();
});

async function mounted(runtime: Runtime): Promise<HTMLElement> {
  root = document.createElement("div");
  document.body.append(root);
  await mount(root, runtime, TEST_GISTS);
  return root;
}

const named = (name: string) => events.filter((e) => e.name === name);

test("gpu: fired when the WebGPU check ends, ready and with shader-f16", async () => {
  await mounted(fakeRuntime().runtime);
  expect(named("gpu")).toEqual([{ name: "gpu", data: { ready: true, f16: true, version: "dev" } }]);
});

test("gpu: a browser without WebGPU is not ready", async () => {
  await mounted(fakeRuntime({ gpu: undefined }).runtime);
  expect(named("gpu")).toEqual([{ name: "gpu", data: { ready: false, f16: false, version: "dev" } }]);
});

test("gpu and error: a GPU whose device won't open has shader-f16 but isn't ready, and the gpu stage failed", async () => {
  const adapter = { ...F16, requestDevice: async () => Promise.reject(new Error("device lost")) };
  await mounted(fakeRuntime({ gpu: { requestAdapter: async () => adapter } }).runtime);
  expect(named("gpu")).toEqual([{ name: "gpu", data: { ready: false, f16: true, version: "dev" } }]);
  expect(named("error")).toEqual([{ name: "error", data: { stage: "gpu", version: "dev" } }]);
});

const text = (e: Element) => (e.textContent ?? "").replace(/\s+/g, " ");
/** The button whose label matches, once the Lab has drawn it. */
async function press(r: HTMLElement, label: RegExp): Promise<void> {
  const find = () => [...r.querySelectorAll("button")].find((b) => !b.hidden && !b.disabled && label.test(b.textContent ?? ""));
  await vi.waitFor(() => expect(find(), `a button matching ${label}`).toBeDefined());
  find()!.click();
}
/** Picks sample `i` in stage 2's menu and uses it, waiting until its files are in. */
async function useSample(r: HTMLElement, i: number): Promise<void> {
  const choice = r.querySelector<HTMLSelectElement>("#lab-sample-choice")!;
  choice.value = String(i);
  r.querySelector<HTMLButtonElement>("#lab-sample-load")!.click();
  await vi.waitFor(() => expect(r.querySelector("#lab-file-status")!.textContent).toMatch(/^Using the sample/));
}
const DOWNLOAD_GEN = /^Download · 578/;
const DOWNLOAD_EMB = /^Download · 91/;

test("download-start and download-done: the whole MB stored when it starts, and the model's size when it ends", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await press(r, DOWNLOAD_GEN);
  await vi.waitFor(() => expect(named("download-done")).toHaveLength(1));
  expect(named("download-start")).toEqual([{ name: "download-start", data: { model: "generator", choice: "qwen3-0.6b", mb: 0, version: "dev" } }]);
  expect(named("download-done")).toEqual([{ name: "download-done", data: { model: "generator", choice: "qwen3-0.6b", mb: 578, version: "dev" } }]);
});

test("download-cancel: the whole MB downloaded when the reader cancels", async () => {
  const { runtime } = fakeRuntime();
  runtime.store.download = (_spec, signal, onProgress) =>
    new Promise((_resolve, reject) => {
      onProgress({ path: "onnx/model.onnx", host: "huggingface.co", done: 12_345_678, total: 91_000_000, bytesPerSecond: 0 });
      signal.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")));
    });
  const r = await mounted(runtime);
  await press(r, DOWNLOAD_EMB);
  await press(r, /^Cancel/);
  await vi.waitFor(() => expect(named("download-cancel")).toHaveLength(1));
  expect(named("download-cancel")[0]).toEqual({ name: "download-cancel", data: { model: "embedder", choice: "all-minilm-l6-v2", mb: 12, version: "dev" } });
  expect(named("download-done")).toEqual([]);
  expect(named("error")).toEqual([]);
});

test("error: a download that fails is the download stage", async () => {
  const { runtime } = fakeRuntime();
  runtime.store.download = async () => {
    throw new TypeError("Failed to fetch");
  };
  const r = await mounted(runtime);
  await press(r, DOWNLOAD_EMB);
  await vi.waitFor(() => expect(named("error")).toHaveLength(1));
  expect(named("error")[0]).toEqual({ name: "error", data: { stage: "download", version: "dev" } });
  expect(named("download-cancel")).toEqual([]);
});

const loadData = (model: string, source: string, choice = model === "generator" ? "qwen3-0.6b" : "all-minilm-l6-v2") => ({ name: "model-load", data: { model, choice, source, ms: expect.any(Number), version: "dev" } });

test("model-load: a model downloaded on this page loads from the download", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await press(r, DOWNLOAD_GEN);
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(1));
  expect(named("model-load")).toEqual([loadData("generator", "download")]);
  expect(named("model-load")[0].data.ms).toBeGreaterThanOrEqual(0);
});

test("model-load: a model stored on an earlier visit loads from storage", async () => {
  const fake = fakeRuntime();
  const r = await mounted(fake.runtime);
  await press(r, DOWNLOAD_EMB);
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(1));
  // A second visit to the same storage.
  r.remove();
  events = [];
  const again = await mounted(fake.runtime);
  await press(again, /^Load · 91/);
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(1));
  expect(named("model-load")).toEqual([loadData("embedder", "storage")]);
});

test("model-load: a model from a picked folder loads from the folder", async () => {
  const r = await mounted(fakeRuntime().runtime);
  pickEmbedderFolder(r, EMBEDDER.folder);
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(1));
  expect(named("model-load")).toEqual([loadData("embedder", "folder")]);
});

test("model-load and download-done: the model chosen from the list, or other for a folder that holds none of them", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const select = r.querySelector<HTMLSelectElement>("#lab-gen-choice")!;
  select.value = "smollm2-360m";
  select.dispatchEvent(new Event("change"));
  await press(r, /^Download · 274/);
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(1));
  expect(named("download-done")[0].data).toMatchObject({ model: "generator", choice: "smollm2-360m" });
  expect(named("model-load")).toEqual([loadData("generator", "download", "smollm2-360m")]);
  const input = r.querySelector<HTMLInputElement>("#lab-emb-folder")!;
  const files = Object.entries({ "config.json": "{}", "tokenizer.json": "{}", "tokenizer_config.json": "{}", "onnx/model.onnx": "x" }).map(([path, body]) => {
    const file = new File([body], path.split("/").pop()!);
    Object.defineProperty(file, "webkitRelativePath", { value: `MARKER-MODEL/${path}` });
    return file;
  });
  Object.defineProperty(input, "files", { value: files });
  input.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(2));
  expect(named("model-load")[1]).toEqual(loadData("embedder", "folder", "other"));
  expect(JSON.stringify(events)).not.toContain("MARKER-MODEL");
});

test("error: a model that fails to load is the load stage", async () => {
  const r = await mounted(fakeRuntime({ loadEmbedder: async () => Promise.reject(new Error("out of memory")) }).runtime);
  await press(r, DOWNLOAD_EMB);
  await vi.waitFor(() => expect(named("error")).toHaveLength(1));
  expect(named("error")).toEqual([{ name: "error", data: { stage: "load", version: "dev" } }]);
  expect(named("model-load")).toEqual([]);
});

test("error: a stored model that can't be read is the load stage", async () => {
  const fake = fakeRuntime();
  const r = await mounted(fake.runtime);
  await press(r, DOWNLOAD_EMB);
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(1));
  r.remove();
  events = [];
  fake.runtime.store.files = async () => Promise.reject(new DOMException("gone", "NotFoundError"));
  const again = await mounted(fake.runtime);
  await press(again, /^Load · 91/);
  await vi.waitFor(() => expect(named("error")).toHaveLength(1));
  expect(named("error")).toEqual([{ name: "error", data: { stage: "load", version: "dev" } }]);
});

test("model-remove: Remove names the model", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await press(r, DOWNLOAD_EMB);
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(1));
  await press(r, /^Remove$/);
  await vi.waitFor(() => expect(named("model-remove")).toHaveLength(1));
  expect(named("model-remove")).toEqual([{ name: "model-remove", data: { model: "embedder", choice: "all-minilm-l6-v2", version: "dev" } }]);
});

/** Types `value` into the text box, as a paste does: one input event. */
function paste(r: HTMLElement, value: string): void {
  const box = r.querySelector<HTMLTextAreaElement>("#lab-text")!;
  box.value = value;
  box.dispatchEvent(new Event("input"));
}
/** Picks the embedder's folder, under the folder name the reader gave it. */
function pickEmbedderFolder(r: HTMLElement, folderName: string): void {
  const input = r.querySelector<HTMLInputElement>("#lab-emb-folder")!;
  const files = EMBEDDER.files.map((f) => {
    const file = new File([new Uint8Array(f.size)], f.path.split("/").pop()!);
    Object.defineProperty(file, "webkitRelativePath", { value: `${folderName}/${f.path}` });
    return file;
  });
  Object.defineProperty(input, "files", { value: files });
  input.dispatchEvent(new Event("change"));
}
/** Adds a folder named `folderName` holding `files` (name to text) through the Add a folder input. */
function pickTextFolder(r: HTMLElement, folderName: string, files: Record<string, string>): void {
  const input = r.querySelector<HTMLInputElement>("#lab-folder")!;
  const picked = Object.entries(files).map(([name, body]) => {
    const file = new File([body], name);
    Object.defineProperty(file, "webkitRelativePath", { value: `${folderName}/${name}` });
    return file;
  });
  Object.defineProperty(input, "files", { value: picked });
  input.dispatchEvent(new Event("change"));
}
/** Types a question. */
function typeQuestion(r: HTMLElement, q: string): void {
  const box = r.querySelector<HTMLInputElement>("#lab-question")!;
  box.value = q;
  box.dispatchEvent(new Event("input"));
}
const THREE_PARAGRAPHS = "The first paragraph.\n\nThe second paragraph.\n\nThe third paragraph.";

test("document: each sample, with its file and chunk counts", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await useSample(r, 0);
  await useSample(r, 1);
  expect(named("document")).toEqual([
    { name: "document", data: { source: "sample", files: 1, chunks: expect.any(Number), version: "dev" } },
    { name: "document", data: { source: "sample", files: 5, chunks: expect.any(Number), version: "dev" } },
  ]);
  for (const e of named("document")) expect(e.data.chunks).toBeGreaterThan(3);
});

test("document: pasted text, once the reader stops typing", async () => {
  const r = await mounted(fakeRuntime().runtime);
  paste(r, "The first");
  paste(r, THREE_PARAGRAPHS);
  await vi.waitFor(() => expect(named("document")).toHaveLength(1), { timeout: 3000 });
  expect(named("document")).toEqual([{ name: "document", data: { source: "paste", files: 1, chunks: 3, version: "dev" } }]);
});

test("document: a file the reader opens", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const input = r.querySelector<HTMLInputElement>("#lab-file")!;
  Object.defineProperty(input, "files", { value: [new File([THREE_PARAGRAPHS], "notes.md")] });
  input.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(named("document")).toHaveLength(1));
  expect(named("document")).toEqual([{ name: "document", data: { source: "file", files: 1, chunks: 3, version: "dev" } }]);
});

test("document: a folder the reader adds, counting only its .txt and .md files", async () => {
  const r = await mounted(fakeRuntime().runtime);
  pickTextFolder(r, "notes", { "a.md": THREE_PARAGRAPHS, "b.txt": "One more.", "c.png": "not text" });
  await vi.waitFor(() => expect(named("document")).toHaveLength(1));
  expect(named("document")).toEqual([{ name: "document", data: { source: "folder", files: 2, chunks: 4, version: "dev" } }]);
});

test("chunking: a slider released, with both values", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const size = r.querySelector<HTMLInputElement>("#lab-size")!;
  size.value = "60";
  size.dispatchEvent(new Event("input"));
  expect(named("chunking")).toEqual([]);
  size.dispatchEvent(new Event("change"));
  expect(named("chunking")).toEqual([{ name: "chunking", data: { size: 60, overlap: expect.any(Number), by: "paragraph", version: "dev" } }]);
  expect(named("chunking")[0].data.overlap).toBe(Number(r.querySelector<HTMLInputElement>("#lab-overlap")!.value));
});

test("chunking: a new Cut at choice, with where it cuts", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const heading = r.querySelector<HTMLInputElement>("#lab-cut-heading")!;
  heading.checked = true;
  heading.dispatchEvent(new Event("change"));
  expect(named("chunking")).toEqual([{ name: "chunking", data: { size: 120, overlap: 30, by: "heading", version: "dev" } }]);
});

test("retrieval: the chunk count released, and nothing while it's dragged", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const topk = r.querySelector<HTMLInputElement>("#lab-topk")!;
  topk.value = "5";
  topk.dispatchEvent(new Event("input"));
  expect(named("retrieval")).toEqual([]);
  topk.dispatchEvent(new Event("change"));
  expect(named("retrieval")).toEqual([{ name: "retrieval", data: { topK: 5, version: "dev" } }]);
});

/** Downloads and loads both models, then gives the Lab `doc` and asks `q`. */
async function askAbout(r: HTMLElement, doc: string, q: string): Promise<void> {
  await press(r, DOWNLOAD_GEN);
  await press(r, DOWNLOAD_EMB);
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(2));
  paste(r, doc);
  // Its document event fires a second after the paste: wait for it, so no timer outlives the test.
  await vi.waitFor(() => expect(named("document")).toHaveLength(1), { timeout: 3000 });
  typeQuestion(r, q);
  await press(r, /^Ask$/);
}
const answers = () => named("answer");

test("ask: the chunk count, the chunking choices and how many are retrieved", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await askAbout(r, THREE_PARAGRAPHS, "Which paragraph comes first?");
  const size = Number(r.querySelector<HTMLInputElement>("#lab-size")!.value);
  const overlap = Number(r.querySelector<HTMLInputElement>("#lab-overlap")!.value);
  expect(named("ask")).toEqual([{ name: "ask", data: { chunks: 3, size, overlap, by: "paragraph", topK: 3, version: "dev" } }]);
});

test("answer: one for each answer written, by mode, and none for a reused one", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await askAbout(r, THREE_PARAGRAPHS, "Which paragraph comes first?");
  await vi.waitFor(() => expect(answers()).toHaveLength(2));
  const fields = (mode: string) => ({ name: "answer", data: { mode, firstTokenMs: expect.any(Number), tokPerSec: expect.any(Number), version: "dev" } });
  expect(answers()).toEqual([fields("rag"), fields("alone")]);
  for (const a of answers()) expect(Number.isInteger(a.data.firstTokenMs)).toBe(true);
  // The same question again: the model alone's answer is reused, not written.
  await press(r, /^Ask$/);
  await vi.waitFor(() => expect(named("ask")).toHaveLength(2));
  await vi.waitFor(() => expect(answers()).toHaveLength(3));
  expect(answers()[2]).toEqual(fields("rag"));
});

test("error: an embedder that fails while asking is the embed stage", async () => {
  const { runtime } = fakeRuntime();
  runtime.loadEmbedder = async () => ({ embed: async () => Promise.reject(new Error("device lost")), dispose: async () => {} });
  const r = await mounted(runtime);
  await askAbout(r, THREE_PARAGRAPHS, "Which paragraph comes first?");
  await vi.waitFor(() => expect(named("error")).not.toHaveLength(0));
  expect(named("error").map((e) => e.data)).toContainEqual({ stage: "embed", version: "dev" });
  expect(named("error").map((e) => e.data.stage)).not.toContain("generate");
});

test("error: a generator that fails is the generate stage", async () => {
  const { runtime } = fakeRuntime();
  runtime.loadGenerator = async () => ({ promptText: () => "", countTokens: () => 0, generate: async () => Promise.reject(new Error("device lost")), dispose: async () => {} });
  const r = await mounted(runtime);
  await askAbout(r, THREE_PARAGRAPHS, "Which paragraph comes first?");
  await vi.waitFor(() => expect(named("error")).toHaveLength(1));
  expect(named("error")).toEqual([{ name: "error", data: { stage: "generate", version: "dev" } }]);
  expect(answers()).toEqual([]);
});

/** A whole run with reader-chosen names and text in every place the Lab takes them: a file, a folder, a pasted document, a question. */
async function wholeRun(r: HTMLElement): Promise<void> {
  const file = r.querySelector<HTMLInputElement>("#lab-file")!;
  Object.defineProperty(file, "files", { value: [new File(["File text, MARKER-FILE-TEXT."], "MARKER-FILE-NAME.md")] });
  file.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(named("document")).toHaveLength(1));
  pickTextFolder(r, "MARKER-TEXT-FOLDER", { "MARKER-FOLDER-FILE.md": "Folder text, MARKER-FOLDER-TEXT." });
  await vi.waitFor(() => expect(named("document")).toHaveLength(2));
  // The embedder from a folder whose name the reader chose.
  pickEmbedderFolder(r, "MARKER-FOLDER");
  await press(r, DOWNLOAD_GEN);
  await vi.waitFor(() => expect(named("model-load")).toHaveLength(2));
  paste(r, `The keeper's log.\n\nIt says MARKER-DOCUMENT in the second paragraph.\n\nThe third.`);
  await vi.waitFor(() => expect(named("document")).toHaveLength(3), { timeout: 3000 });
  typeQuestion(r, "What does MARKER-QUESTION mean?");
  await press(r, /^Ask$/);
  await vi.waitFor(() => expect(answers()).toHaveLength(2));
}

test("privacy: nothing the reader typed or picked reaches an event", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await wholeRun(r);
  // The run reached every kind of event a reader's input could leak into.
  expect(new Set(events.map((e) => e.name))).toEqual(new Set(["gpu", "document", "model-load", "download-start", "download-done", "ask", "answer"]));
  // The Lab drew the reader's text and names, so the markers are on the page; none is in an event.
  expect(text(r)).toContain("MARKER-QUESTION");
  const sent = JSON.stringify(events);
  for (const marker of ["MARKER-FILE-TEXT", "MARKER-FILE-NAME", "MARKER-TEXT-FOLDER", "MARKER-FOLDER-FILE", "MARKER-FOLDER-TEXT", "MARKER-FOLDER", "MARKER-DOCUMENT", "MARKER-QUESTION"]) expect(sent).not.toContain(marker);
});

test("the Lab sends no analytics itself: across a whole run, the only requests go to Hugging Face", async () => {
  // Every way a request leaves the page: the runtime's fetch (the fake's download makes one) and the browser's own fetch, beacon and XHR.
  const fake = fakeRuntime();
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (input: unknown) => (sent.push(String(input)), new Response(null)));
  vi.spyOn(navigator, "sendBeacon").mockImplementation((url) => (sent.push(String(url)), true));
  vi.spyOn(XMLHttpRequest.prototype, "open").mockImplementation(function (_method: string, url: string | URL) {
    sent.push(String(url));
  });
  try {
    const r = await mounted(fake.runtime);
    await wholeRun(r);
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
  const all = [...fake.fetched, ...sent];
  expect(all).not.toHaveLength(0);
  for (const url of all) expect(new URL(url, location.href).hostname, url).toMatch(/^(huggingface\.co|.+\.hf\.co)$/);
});
