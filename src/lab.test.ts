// Mounting the Lab with a fake runtime: no GPU, no network, no real storage.
// The tests read only what mount() draws and what it hands the runtime.
import { afterEach, expect, test, vi } from "vitest";
import { F16, fakeRuntime } from "./fake-runtime";
import { mount } from "./lab";
import { RELIEF_MARGIN } from "./map";
import { aboutSize, EMBEDDER, EMBEDDERS, GENERATOR, GENERATORS, MAP_MAX_ZOOM, modelSize } from "./logic";
import type { Runtime } from "./runtime";
import { TEST_GISTS } from "./test-gists";

let root: HTMLElement;
async function mounted(runtime: Runtime): Promise<HTMLElement> {
  root = document.createElement("div");
  document.body.append(root);
  await mount(root, runtime, TEST_GISTS);
  return root;
}

afterEach(() => {
  root?.remove();
  localStorage.clear();
});

/** Picks sample `i` in stage 2's menu and uses it, waiting until its files are in. */
async function useSample(r: HTMLElement, i: number): Promise<void> {
  const choice = r.querySelector<HTMLSelectElement>("#lab-sample-choice")!;
  choice.value = String(i);
  r.querySelector<HTMLButtonElement>("#lab-sample-load")!.click();
  await vi.waitFor(() => expect(r.querySelector("#lab-file-status")!.textContent).toMatch(/^Using the sample/));
}
const text = (e: Element) => (e.textContent ?? "").replace(/\s+/g, " ");
const button = (r: HTMLElement, label: RegExp) => {
  const found = [...r.querySelectorAll("button")].filter((b) => label.test(b.textContent ?? ""));
  expect(found.length, `buttons matching ${label}`).toBeGreaterThan(0);
  return found;
};

test("the Lab draws every stage and the help that lived in the blog's page", async () => {
  const r = await mounted(fakeRuntime().runtime);
  // Six numbered stages on one sideways strip, the models first; a pill in the header for each.
  // Each heading says what happens there; each pill is a short name for it.
  expect([...r.querySelectorAll(".lab-strip .lab-step > h2")].map(text)).toEqual(["1 Get the two models", "2 Add the text to search", "3 Cut the text into chunks", "4 Ask, and find the closest chunks", "5 The answer with the chunks", "6 The answer from the model alone"]);
  expect([...r.querySelectorAll("nav .lab-pill")].map(text)).toEqual(["1 Models", "2 Your files", "3 Chunks", "4 Ask and retrieve", "5 With retrieval", "6 The model alone"]);
  // Stages 5 and 6 share one grid, so their answers and prompts line up; each side's timing lines sit in one row.
  expect([...r.querySelectorAll(".lab-strip > .lab-pair > .lab-step")].map((s) => s.id)).toEqual(["lab-stage-5", "lab-stage-6"]);
  expect([...r.querySelectorAll(".lab-pair .lab-side")].map((s) => [...s.children].map((c) => c.tagName.toLowerCase()))).toEqual([
    ["p", "p", "pre", "div", "p", "pre"],
    ["p", "p", "pre", "div", "p", "pre"],
  ]);
  const all = text(r);
  // The desktop and phone note.
  expect(all).toContain("Best on a desktop");
  expect(all).toContain("about 670 MB in all");
  // The phone note stays in sight, in the header's intro, whose fold starts open.
  const desktop = r.querySelector(".lab-desktop")!;
  expect(desktop.closest("header .lab-intro")).not.toBeNull();
  expect(desktop.closest("details")!.open).toBe(true);
  // WebGPU is ready, so How to turn WebGPU on is gone.
  expect(all).not.toContain("How to turn WebGPU on");
  expect(r.querySelector(".lab-help")).toBeNull();
  // The model instructions, with the hf commands for readers who use the CLI.
  expect(all).toContain('hf download onnx-community/Qwen3-0.6B-ONNX --revision 79346d370dfae34801d26993fda9ae2372900fd0 --include "*.json" --include "onnx/model_q4f16.onnx*" --local-dir ~/Downloads/qwen3-0.6b');
  expect(all).toContain('hf download Xenova/all-MiniLM-L6-v2 --revision 751bff37182d3f1213fa05d7196b954e230abad9 --include "*.json" --include "onnx/model.onnx*" --local-dir ~/Downloads/all-minilm-l6-v2');
  // The rest of the stages: input, chunking, the map, the ranked chunks and both answers.
  expect([...r.querySelectorAll("#lab-sample-choice option")].map(text)).toEqual(["Harbor Point lighthouse", "Alder Street garden"]);
  button(r, /^Use the sample$/);
  expect(r.querySelector("textarea")).not.toBeNull();
  expect([...r.querySelectorAll("input[type=range]")]).toHaveLength(3);
  expect(r.querySelector("svg")).not.toBeNull();
  expect(r.querySelector("#lab-panels")).not.toBeNull();
  // The header says what the whole Lab does, above every stage, in a fold that starts open.
  expect(text(r.querySelector("header .lab-title")!)).toBe("RAG in your browser");
  expect(text(r.querySelector("header .lab-intro")!)).toContain("This Lab runs retrieval-augmented generation (RAG) in your browser, on your GPU.");
  expect(text(r.querySelector(".lab-step")!)).toContain("WebGPU is ready");
  // No version line on the page: the header's "i" opens a card that names it (src/version.ts; "dev" unstamped).
  expect(r.querySelector(".lab-version")).toBeNull();
  const about = r.querySelector<HTMLButtonElement>("header .lab-bar-row > button[aria-label='About this Lab']")!;
  const card = r.querySelector(`#${about.getAttribute("popovertarget")}`)!;
  expect(card.hasAttribute("popover")).toBe(true);
  // Rows of links: the build, the repository and its issues; no Copy button.
  const links = [...card.querySelectorAll("a")].map((a) => [text(a), a.getAttribute("href")]);
  expect(links).toEqual([
    ["dev", "https://github.com/StanleyGoldman/rag-in-your-browser"],
    ["StanleyGoldman/rag-in-your-browser", "https://github.com/StanleyGoldman/rag-in-your-browser"],
    ["Open an issue", "https://github.com/StanleyGoldman/rag-in-your-browser/issues"],
  ]);
  expect([...card.querySelectorAll("dt")].map(text)).toEqual(["Version", "Source", "Bugs"]);
  expect(card.querySelector("button")).toBeNull();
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

test("stage 1 holds both models in one panel: the download first, said once, then one folder section, collapsed", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await vi.waitFor(() => expect(button(r, /^Download · /)).toHaveLength(2));
  const downloads = button(r, /^Download · /);
  expect(downloads.map(text)).toEqual(["Download · 91.1 MB", "Download · 578.9 MB"]);
  // Each button names its model, since both rows read "Download".
  expect(downloads.map((b) => text(r.querySelector(`#${b.getAttribute("aria-describedby")}`)!))).toEqual(["1a. The embedder", "1b. The generator"]);
  // Where the files come from is said once for both.
  const panel = r.querySelector(".lab-models")!;
  expect(text(panel).match(/from Hugging Face/g)).toHaveLength(1);
  expect(text(panel)).toMatch(/recommended/i);
  // One folder section for both pickers, after the downloads, closed.
  const folders = [...r.querySelectorAll<HTMLInputElement>("#lab-stage-1 input[type=file][webkitdirectory]")];
  expect(folders).toHaveLength(2);
  const details = new Set(folders.map((f) => f.closest("details")));
  expect(details.size).toBe(1);
  const [section] = details;
  expect(section!.open).toBe(false);
  expect(text(section!.querySelector("summary")!)).toMatch(/already have/i);
  // The summary asks once; the text under it doesn't ask again.
  const body = text(section!).replace(text(section!.querySelector("summary")!), "");
  expect(body).not.toMatch(/already/i);
  for (const d of downloads) expect(d.compareDocumentPosition(section!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The hf commands are behind the folder path too.
  for (const code of [...r.querySelectorAll("code")].filter((c) => text(c).startsWith("hf download"))) expect(code.closest("details")?.open).toBe(false);
});

test("stage 3 shows the map first, the chunking controls under it", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const stage = r.querySelector("#lab-stage-3")!;
  expect(stage.classList.contains("lab-stage-wide")).toBe(true);
  const map = stage.querySelector("#lab-map")!;
  expect(map.compareDocumentPosition(stage.querySelector("#lab-size")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
  // How to turn WebGPU on, with the Linux flags.
  const all = text(r);
  expect(all).toContain("chrome://flags");
  expect(all).toContain("#enable-unsafe-webgpu");
  expect(all).toContain("#enable-vulkan");
  expect(all).toContain("dom.webgpu.enabled");
  expect(r.querySelector('#lab-gpu-help a[href="https://enablegpu.com/"]')).not.toBeNull();
  expect(configured).toHaveLength(0);
});

test("the WebGPU help opens on this browser's tab, and a click or an arrow key picks another", async () => {
  const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:161.0) Gecko/20100101 Firefox/161.0";
  const r = await mounted(fakeRuntime({ gpu: undefined, userAgent: firefox }).runtime);
  const shown = () => [...r.querySelectorAll<HTMLElement>('#lab-gpu-help [role="tabpanel"]')].filter((p) => !p.hidden).map((p) => p.id);
  const tab = (name: string) => r.querySelector<HTMLButtonElement>(`#lab-gpu-tab-${name}`)!;
  expect(shown()).toEqual(["lab-gpu-panel-firefox"]);
  expect(tab("firefox").getAttribute("aria-selected")).toBe("true");
  expect([tab("chrome").tabIndex, tab("firefox").tabIndex, tab("other").tabIndex]).toEqual([-1, 0, -1]);
  tab("chrome").click();
  expect(shown()).toEqual(["lab-gpu-panel-chrome"]);
  tab("chrome").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  expect(shown()).toEqual(["lab-gpu-panel-other"]);
});

test("pressing Download stores the generator and loads it from the browser's storage", async () => {
  const { runtime, loaded } = fakeRuntime();
  const r = await mounted(runtime);
  await vi.waitFor(() => expect(button(r, /^Download · 578/)).toHaveLength(1));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded Qwen3 0.6B from the download, now in this browser's storage"));
  expect(loaded).toEqual([GENERATOR.folder]);
});

test("the GPU memory gauge counts each model's buffers, and the working space, against what the generator needs", async () => {
  // A device whose buffers the gauge can count; the models make theirs as they load, as ONNX Runtime does.
  const device = { createBuffer: (d: { size: number }) => ({ size: d.size, destroy: () => {} }) };
  type Made = { size: number; destroy(): void };
  // Every buffer is kept, as a loaded model keeps its own: the gauge stops counting one the garbage collector takes (gpu-memory.ts), so a buffer dropped here could vanish mid-test.
  const kept: Made[] = [];
  const make = (dev: unknown, size: number) => {
    const b = (dev as typeof device).createBuffer({ size }) as Made;
    kept.push(b);
    return b;
  };
  let scratch: Made | null = null;
  const base = fakeRuntime();
  const { runtime } = fakeRuntime({
    gpu: { requestAdapter: async () => ({ ...F16, requestDevice: async () => device }) },
    loadGenerator: async (name, spec, dev, p) => (make(dev, 600_000_000), base.runtime.loadGenerator(name, spec, dev, p)),
    loadEmbedder: async (name, spec, dev, p) => (make(dev, 90_000_000), base.runtime.loadEmbedder(name, spec, dev, p)),
  });
  const r = await mounted(runtime);
  const gauge = r.querySelector<HTMLElement>("#lab-mem")!;
  expect(gauge.hidden).toBe(false);
  // Stage 1, under the GPU check.
  expect(gauge.closest("#lab-stage-1")).not.toBeNull();
  expect(gauge.previousElementSibling!.classList.contains("lab-gpu")).toBe(true);
  expect(text(gauge)).toContain("GPU memory the Lab is using 0 B");
  expect(text(gauge)).not.toContain("▲");
  await vi.waitFor(() => expect(button(r, /^Download · /)).toHaveLength(2));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded Qwen3 0.6B from the download"));
  button(r, /^Download · 91/)[0].click();
  await vi.waitFor(() => expect(r.classList.contains("lab-ready")).toBe(true));
  // A buffer made while nothing loads is working space; destroyed, it stops counting.
  scratch = make(device, 10_000_000);
  await vi.waitFor(() => expect(text(r.querySelector("#lab-mem-total")!)).toBe("700.0 MB"));
  const row = (p: string) => text(r.querySelector(`#lab-mem-row-${p}`)!);
  expect(row("generator")).toBe("The generator (step 1b) 600.0 MB");
  expect(row("embedder")).toBe("The embedder (step 1a) 90.0 MB");
  expect(row("working")).toBe("Working space for answers and embeddings 10.0 MB");
  scratch.destroy();
  await vi.waitFor(() => expect(text(r.querySelector("#lab-mem-total")!)).toBe("690.0 MB"));
  expect(text(r.querySelector("#lab-mem-peak")!)).toBe("700.0 MB");
  // The bar: the embedder's part first, then the generator's, on a scale with room past the 1 GB the generator needs.
  const rect = (p: string) => r.querySelector(`rect.lab-mem-${p}`)!;
  expect([rect("generator").getAttribute("x"), rect("generator").getAttribute("width")]).toEqual(["72.0", "480.0"]);
  expect([rect("embedder").getAttribute("x"), rect("embedder").getAttribute("width")]).toEqual(["0.0", "72.0"]);
  expect(text(r.querySelector("#lab-mem-max")!)).toBe("1.3 GB");
});

test("models load in turn: the second one pressed waits for the first to finish loading", async () => {
  let finish = () => {};
  const base = fakeRuntime();
  const { runtime, loaded } = fakeRuntime({
    loadGenerator: (name, spec, dev, p) => new Promise((resolve) => (finish = () => resolve(base.runtime.loadGenerator(name, spec, dev, p)))),
    loadEmbedder: async (name, spec, dev, p) => (loaded.push(name), base.runtime.loadEmbedder(name, spec, dev, p)),
  });
  const r = await mounted(runtime);
  await vi.waitFor(() => expect(button(r, /^Download · /)).toHaveLength(2));
  // Pressed together, as readers do: the generator gets there first.
  button(r, /^Download · 578/)[0].click();
  button(r, /^Download · 91/)[0].click();
  await vi.waitFor(() => expect(text(r.querySelector("#lab-gen-status")!)).toContain("Reading Qwen3 0.6B's weights"));
  await vi.waitFor(() => expect(text(r.querySelector("#lab-emb-status")!)).toBe("Waiting for the generator (step 1b) to finish loading…"));
  expect(loaded).toEqual([]);
  finish();
  await vi.waitFor(() => expect(r.classList.contains("lab-ready")).toBe(true));
  expect(loaded).toEqual([EMBEDDERS[0].folder]);
  expect(text(r.querySelector("#lab-emb-status")!)).toContain("Loaded all-MiniLM-L6-v2");
});

test("the GPU memory gauge stays hidden when the device can't be counted or there's no WebGPU", async () => {
  // The fake runtime's device has no createBuffer.
  expect((await mounted(fakeRuntime().runtime)).querySelector<HTMLElement>("#lab-mem")!.hidden).toBe(true);
  root.remove();
  expect((await mounted(fakeRuntime({ gpu: undefined }).runtime)).querySelector<HTMLElement>("#lab-mem")!.hidden).toBe(true);
});

test("once both models load, stage 1 is marked done and the strip stays where the reader left it", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const strip = r.querySelector<HTMLElement>(".lab-strip")!;
  const moves: unknown[] = [];
  strip.scrollTo = ((to: unknown) => void moves.push(to)) as typeof strip.scrollTo;
  await vi.waitFor(() => expect(button(r, /^Download · /)).toHaveLength(2));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded Qwen3 0.6B from the download"));
  // One model isn't enough to mark stage 1 done.
  expect(r.classList.contains("lab-ready")).toBe(false);
  button(r, /^Download · 91/)[0].click();
  await vi.waitFor(() => expect(r.classList.contains("lab-ready")).toBe(true));
  // The strip doesn't scroll on its own: the reader may still be reading stage 1.
  expect(moves).toEqual([]);
  expect(text(r.querySelector("#lab-ask-hint")!)).toBe("Add a file with some text to ask about (step 2).");
});

test("a stage's pill scrolls the strip to it, leaving the page's URL alone", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const strip = r.querySelector<HTMLElement>(".lab-strip")!;
  const moves: unknown[] = [];
  strip.scrollTo = ((to: unknown) => void moves.push(to)) as typeof strip.scrollTo;
  const pill = [...r.querySelectorAll<HTMLAnchorElement>(".lab-pill")].find((a) => text(a) === "4 Ask and retrieve")!;
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  const lit = () => [...r.querySelectorAll<HTMLElement>(".lab-pill-on")].map((a) => [text(a), a.getAttribute("aria-current")]);
  // The stage you're on starts as 1; a click lights the stage it goes to and every one before it, with only its own the current step.
  expect(lit()).toEqual([["1 Models", "step"]]);
  pill.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  expect(moves).toHaveLength(1);
  expect(lit()).toEqual([
    ["1 Models", null],
    ["2 Your files", null],
    ["3 Chunks", null],
    ["4 Ask and retrieve", "step"],
  ]);
  expect(r.querySelectorAll("[aria-current]")).toHaveLength(1);
});

/** The files in stage 2's list, as shown: folder, name and word count. */
const listed = (r: HTMLElement) => [...r.querySelectorAll<HTMLElement>(".lab-doc-pick")].map((b) => b.title + text(b.querySelector(".lab-doc-words")!));
const typeInto = (box: HTMLInputElement | HTMLTextAreaElement, value: string, event = "input") => {
  box.value = value;
  box.dispatchEvent(new Event(event));
};

test("files: make one, name it, write in it, open another, and remove them", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const name = r.querySelector<HTMLInputElement>("#lab-doc-name")!;
  const box = r.querySelector<HTMLTextAreaElement>("#lab-text")!;
  const chunks = r.querySelector("#lab-chunks")!;
  expect(listed(r)).toEqual([]);
  expect(name.disabled).toBe(true);

  button(r, /^New file$/)[0].click();
  expect(listed(r)).toEqual(["untitled.md0 words"]);
  expect(name.value).toBe("untitled.md");
  typeInto(name, "notes/keepers.md", "change");
  typeInto(box, "Abigail Thorne kept the light.\n\nSamuel Pike came next.");
  expect(listed(r)).toEqual(["notes/keepers.md9 words"]);
  expect(text(chunks)).toContain("2 chunks from 2 paragraphs in 1 file");

  // A second file under a name already taken gets a free one; the list stays in name order.
  button(r, /^New file$/)[0].click();
  typeInto(name, "notes/keepers.md", "change");
  expect(name.value).toBe("notes/keepers-2.md");
  typeInto(box, "The tower is 54 feet tall.");
  expect(listed(r)).toEqual(["notes/keepers-2.md6 words", "notes/keepers.md9 words"]);
  expect(text(chunks)).toContain("3 chunks from 3 paragraphs in 2 files");

  // Clicking a file opens it in the editor.
  (r.querySelectorAll<HTMLButtonElement>(".lab-doc-pick")[1]).click();
  expect(name.value).toBe("notes/keepers.md");
  expect(box.value).toContain("Samuel Pike");
  expect(r.querySelector(".lab-doc-open")!.textContent).toContain("keepers.md");

  // Removing the open file opens the one left.
  r.querySelector<HTMLButtonElement>('[aria-label="Remove notes/keepers.md"]')!.click();
  expect(listed(r)).toEqual(["notes/keepers-2.md6 words"]);
  expect(box.value).toBe("The tower is 54 feet tall.");
  button(r, /^Remove all$/)[0].click();
  expect(listed(r)).toEqual([]);
  expect(box.value).toBe("");
  expect(text(chunks)).toBe("No text yet.");

  // Typing with no file open starts one.
  typeInto(box, "Pasted text.");
  expect(listed(r)).toEqual(["untitled.md2 words"]);
});

test("files: a sample is a pinned gist, which replaces the files and lists its description's questions", async () => {
  const { runtime, fetched } = fakeRuntime();
  const r = await mounted(runtime);
  await useSample(r, 0);
  expect(listed(r)).toHaveLength(1);
  expect(fetched).toContain(`https://api.github.com/gists/${TEST_GISTS[0].id}/${TEST_GISTS[0].revision}`);
  expect(text(r.querySelector("#lab-file-status")!)).toBe('Using the sample "Harbor Point lighthouse": one file summarized from Wikipedia, CC BY-SA 4.0. Questions to try:');
  const prompts = () => [...r.querySelectorAll("#lab-sample-prompts .lab-prompt-text")].map(text);
  expect(prompts()).toEqual(["When did the storm wreck the boat shed?", "Who was the first keeper of the Harbor Point lighthouse?"]);
  // Each is a numbered row that ends with its own Ask button.
  expect([...r.querySelectorAll("#lab-sample-prompts .lab-prompt-n")].map(text)).toEqual(["1", "2"]);
  expect([...r.querySelectorAll("#lab-sample-prompts .lab-prompt-ask")].map((b) => b.getAttribute("aria-label"))).toEqual([
    'Ask "When did the storm wreck the boat shed?"',
    'Ask "Who was the first keeper of the Harbor Point lighthouse?"',
  ]);

  await useSample(r, 1);
  // A gist holds no folders: the files sit flat in a folder named for the sample.
  expect(listed(r).map((l) => l.replace(/\d+ words$/, ""))).toEqual([
    "alder-street-garden/calendar.md",
    "alder-street-garden/compost.md",
    "alder-street-garden/plots.md",
    "alder-street-garden/README.md",
    "alder-street-garden/rules.md",
  ]);
  // The folder they share is said once, above the list.
  expect(text(r.querySelector("#lab-docs-root")!)).toBe("alder-street-garden/");
  expect(text(r.querySelectorAll(".lab-doc-pick")[0])).toBe("calendar.md76 words");
  // The README opens first, as a reader would start.
  expect(r.querySelector<HTMLInputElement>("#lab-doc-name")!.value).toBe("alder-street-garden/README.md");
  expect(text(r.querySelector("#lab-chunks")!)).toContain("in 5 files");
  expect(prompts()).toHaveLength(2);

  // Anything else said in the hint takes the questions away.
  button(r, /^New file$/)[0].click();
  expect(prompts()).toEqual([]);
  expect(r.querySelector<HTMLElement>("#lab-sample-prompts")!.hidden).toBe(true);
});

test("files: with no samples listed, the samples' box is hidden", async () => {
  root = document.createElement("div");
  document.body.append(root);
  await mount(root, fakeRuntime().runtime, []);
  expect(root.querySelector<HTMLElement>("#lab-samples")!.hidden).toBe(true);
});

test("files: a folder adds its .txt and .md files under their paths, skipping hidden ones, and a file of the same name replaces one", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const input = r.querySelector<HTMLInputElement>("#lab-folder")!;
  const files = Object.entries({ "a.md": "One.", ".git/HEAD.txt": "ref", "pic.png": "x", "sub/b.txt": "Two words." }).map(([path, body]) => {
    const f = new File([body], path.split("/").pop()!);
    Object.defineProperty(f, "webkitRelativePath", { value: `docs/${path}` });
    return f;
  });
  Object.defineProperty(input, "files", { value: files });
  input.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(listed(r)).toEqual(["docs/a.md1 words", "docs/sub/b.txt2 words"]));
  expect(text(r.querySelector("#lab-file-status")!)).toContain("Skipped 2");

  const one = r.querySelector<HTMLInputElement>("#lab-file")!;
  const again = new File(["One, again, longer."], "a.md");
  Object.defineProperty(again, "webkitRelativePath", { value: "docs/a.md" });
  Object.defineProperty(one, "files", { value: [again] });
  one.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(listed(r)).toEqual(["docs/a.md3 words", "docs/sub/b.txt2 words"]));
});

test("files: a gist adds its .txt and .md files under a folder named for it, reading a cut-short file from its raw link", async () => {
  const id = "6cad326836d38bd3a7ae";
  const raw = "https://gist.githubusercontent.com/octocat/6cad326836d38bd3a7ae/raw/abc/long.txt";
  const { runtime, fetched } = fakeRuntime({
    fetch: async (input) => {
      fetched.push(String(input));
      if (String(input) === `https://api.github.com/gists/${id}`)
        return Response.json({
          id,
          owner: { login: "octocat" },
          files: {
            "a.md": { filename: "a.md", content: "One two." },
            "long.txt": { filename: "long.txt", content: "Cut", truncated: true, raw_url: raw },
            "x.py": { filename: "x.py", content: "pass" },
          },
        });
      if (String(input) === raw) return new Response("Three four five.");
      return new Response(null, { status: 404 });
    },
  });
  const r = await mounted(runtime);
  const input = r.querySelector<HTMLInputElement>("#lab-gist")!;
  const add = r.querySelector<HTMLButtonElement>("#lab-gist-load")!;
  expect(add.disabled).toBe(true);
  input.value = `https://gist.github.com/octocat/${id}`;
  input.dispatchEvent(new Event("input"));
  expect(add.disabled).toBe(false);
  add.click();
  await vi.waitFor(() => expect(listed(r)).toEqual(["gist-octocat-6cad326/a.md2 words", "gist-octocat-6cad326/long.txt3 words"]));
  expect(fetched).toContain(raw);
  expect(text(r.querySelector("#lab-file-status")!)).toMatch(/Read 2 files, .* from gist 6cad326836d38bd3a7ae\. Skipped 1/);
  expect(input.value).toBe("");

  input.value = "not a gist";
  input.dispatchEvent(new Event("input"));
  add.click();
  await vi.waitFor(() => expect(text(r.querySelector("#lab-file-status")!)).toContain("isn't a gist link or id"));

  input.value = "abcdef01";
  input.dispatchEvent(new Event("input"));
  add.click();
  await vi.waitFor(() => expect(text(r.querySelector("#lab-file-status")!)).toContain("no gist with that id"));
  expect(listed(r)).toHaveLength(2);
});

test("the map colours each dot by its file, with a key, once there's more than one file", async () => {
  const { runtime } = fakeRuntime();
  // Vectors that differ, so the map has spread to draw.
  runtime.loadEmbedder = async () => ({ embed: async (ts) => ts.map((t) => new Float32Array([t.length % 7, t.length % 5, t.length % 3])), dispose: async () => {} });
  const r = await mounted(runtime);
  await vi.waitFor(() => expect(button(r, /^Download · 91/)).toHaveLength(1));
  button(r, /^Download · 91/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded all-MiniLM-L6-v2"));

  await useSample(r, 0);
  await vi.waitFor(() => expect(r.querySelectorAll("#lab-map .lab-pt").length).toBeGreaterThan(3));
  expect(r.querySelector("#lab-map")!.classList.contains("lab-map-files")).toBe(false);
  expect(r.querySelectorAll("#lab-map-legend li")).toHaveLength(0);

  await useSample(r, 1);
  await vi.waitFor(() => expect(r.querySelectorAll("#lab-map-legend li")).toHaveLength(5));
  expect(r.querySelector("#lab-map")!.classList.contains("lab-map-files")).toBe(true);
  // Each dot's colour class is its file's, the same as that file's swatch in the list.
  const listClass = new Map(
    [...r.querySelectorAll<HTMLElement>(".lab-doc-pick")].map((b) => [b.title.split("/").pop(), b.querySelector(".lab-swatch")!.classList[1]]),
  );
  expect(new Set(listClass.values()).size).toBe(5);
  const fileOf = (g: Element) => text(r.querySelector(`.lab-panel[data-i="${g.getAttribute("data-i")}"] .lab-panel-meta`)!).match(/([\w.]+) · ¶/)![1];
  for (const g of r.querySelectorAll("#lab-map .lab-pt")) expect(g.classList).toContain(listClass.get(fileOf(g)));

  // Hovering a file in the key lights its dots and fades the other files in the key.
  const svg = r.querySelector("#lab-map")!;
  const key = [...r.querySelectorAll("#lab-map-legend li")].find((li) => text(li) === "plots.md")!;
  key.dispatchEvent(new Event("pointerover", { bubbles: true }));
  expect(svg.classList.contains("lab-map-has-file")).toBe(true);
  const lit = [...svg.querySelectorAll(".lab-pt.lab-file-lit")];
  expect(lit.length).toBeGreaterThan(0);
  expect(new Set(lit.map(fileOf))).toEqual(new Set(["plots.md"]));
  expect([...r.querySelectorAll("#lab-map-legend li.lab-key-lit")].map(text)).toEqual(["plots.md"]);
  r.querySelector("#lab-map-legend")!.dispatchEvent(new Event("pointerleave"));
  expect(svg.classList.contains("lab-map-has-file")).toBe(false);
  expect(svg.querySelectorAll(".lab-file-lit")).toHaveLength(0);

  // Hovering a dot lights its file in the key.
  const dot = svg.querySelector(".lab-pt")!;
  dot.querySelector(".lab-map-hit")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
  expect([...r.querySelectorAll("#lab-map-legend li.lab-key-lit")].map(text)).toEqual([fileOf(dot)]);
});

/** The Lab with both models loaded and the one-file sample in: an embedder whose vectors differ, so the map has spread. */
async function withSample(): Promise<HTMLElement> {
  const { runtime } = fakeRuntime();
  runtime.loadEmbedder = async () => ({
    embed: async (ts) => ts.map((t) => new Float32Array([t.length % 7, t.length % 5, t.length % 3, /storm|boat|shed/i.test(t) ? 4 : 0])),
    dispose: async () => {},
  });
  const r = await mounted(runtime);
  await vi.waitFor(() => expect(button(r, /^Download · 91/)).toHaveLength(1));
  button(r, /^Download · 91/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded all-MiniLM-L6-v2"));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(r.classList.contains("lab-ready")).toBe(true));
  await useSample(r, 0);
  await vi.waitFor(() => expect(r.querySelectorAll("#lab-map .lab-pt").length).toBeGreaterThan(3));
  return r;
}
const askIt = async (r: HTMLElement, q: string) => {
  typeInto(r.querySelector<HTMLInputElement>("#lab-question")!, q);
  r.querySelector<HTMLButtonElement>("#lab-ask")!.click();
  await vi.waitFor(() => expect(r.querySelectorAll(".lab-panel-top")).toHaveLength(3));
  await vi.waitFor(() => expect(r.querySelector<HTMLButtonElement>("#lab-ask")!.disabled).toBe(false));
};
const chips = (r: HTMLElement) => [...r.querySelectorAll(".lab-panel-chip")].map(text);

test("stage 4 has a panel per chunk: in file order before a question, then the top 3 large and the rest by score", async () => {
  const r = await withSample();
  const dots = r.querySelectorAll("#lab-map .lab-pt").length;
  await vi.waitFor(() => expect(r.querySelectorAll(".lab-panel")).toHaveLength(dots));
  expect(r.querySelectorAll(".lab-panel-top")).toHaveLength(0);
  expect(chips(r)).toEqual(Array.from({ length: dots }, (_, k) => `chunk ${k + 1}`));
  expect(text(r.querySelector(".lab-panels-title")!)).toBe(`Every chunk, in file order (${dots}). Ask a question to rank them.`);
  expect(r.querySelectorAll(".lab-panel-score, .lab-panel-bar")).toHaveLength(0);

  await askIt(r, "When did the storm wreck the boat shed?");
  expect(chips(r)).toEqual(Array.from({ length: dots }, (_, k) => `#${k + 1}`));
  expect(text(r.querySelector(".lab-panels-title")!)).toBe(`Every other chunk, by score (${dots - 3})`);
  const scores = [...r.querySelectorAll(".lab-panel-score")].map((e) => Number(text(e)));
  expect(scores).toEqual([...scores].sort((a, b) => b - a));
  // The best score fills its bar; each panel says its file and place, and where the map puts it.
  expect(r.querySelector<HTMLElement>(".lab-panel-top .lab-panel-fill")!.dataset.w).toBe("100");
  const first = r.querySelector(".lab-panel-top")!;
  expect(text(first)).toMatch(/harbor-point-lighthouse\.md · ¶\d+ · \d+ words/);
  expect(text(first)).toMatch(/Score: 1st\. Map: \d+(st|nd|rd|th) nearest Q · the map (agrees|puts it \d+ places (further|closer))/);
  // The question's words are marked in the chunks' text.
  const marks = [...r.querySelectorAll(".lab-panel-text mark")].map((m) => text(m).toLowerCase());
  expect(marks.length).toBeGreaterThan(0);
  for (const m of marks) expect(m).toMatch(/^(storm|wreck|boat|shed)/);
});

test("stage 4's count sets how many chunks are retrieved: the large panels, the map's lines and the prompt follow it", async () => {
  const r = await withSample();
  await askIt(r, "When did the storm wreck the boat shed?");
  const topk = r.querySelector<HTMLInputElement>("#lab-topk")!;
  const stale = r.querySelector<HTMLElement>("#lab-stale")!;
  const slide = (n: number) => {
    topk.value = String(n);
    topk.dispatchEvent(new Event("input"));
  };
  expect(r.querySelectorAll("#lab-map .lab-map-link")).toHaveLength(3);
  // Moving it redraws the same ranking with more retrieved, and the answer from 3 goes stale.
  slide(5);
  expect(r.querySelectorAll(".lab-panel-top")).toHaveLength(5);
  expect(r.querySelectorAll("#lab-map .lab-map-link")).toHaveLength(5);
  expect([...r.querySelectorAll(".lab-topk")].map(text)).toEqual(["5 chunks", "5 chunks", "5 chunks"]);
  expect(text(r.querySelector("#lab-topk-out")!)).toBe("5 chunks");
  expect(stale.hidden).toBe(false);
  // Back at 3, the answer stands again.
  slide(3);
  expect(stale.hidden).toBe(true);
  expect(text(r.querySelector("#lab-rag-status")!)).toBe("Written.");
  // Asked with 1, the prompt holds the best chunk alone.
  slide(1);
  expect(text(r.querySelector("#lab-topk-out")!)).toBe("1 chunk");
  r.querySelector<HTMLButtonElement>("#lab-ask")!.click();
  await vi.waitFor(() => expect(r.querySelector("#lab-prompt")!.textContent).not.toBe(""));
  await vi.waitFor(() => expect(r.querySelector<HTMLButtonElement>("#lab-ask")!.disabled).toBe(false));
  expect(stale.hidden).toBe(true);
  const best = r.querySelector(".lab-panel-top .lab-panel-text")!.textContent!;
  const second = r.querySelector(".lab-panels-rest .lab-panel-text")!.textContent!;
  const prompt = r.querySelector("#lab-prompt")!.textContent!;
  expect(prompt).toContain(best);
  expect(prompt).not.toContain(second);
});

test("Cut at headings: heading lines leave the chunks, and each chunk carries its headings to the embedder, its panel and the prompt", async () => {
  const { runtime } = fakeRuntime();
  const seen: string[] = [];
  runtime.loadEmbedder = async () => ({ embed: async (ts) => (seen.push(...ts), ts.map((t) => new Float32Array([t.length % 7, t.length % 5, t.length % 3, 1]))), dispose: async () => {} });
  const r = await mounted(runtime);
  await vi.waitFor(() => expect(button(r, /^Download · 91/)).toHaveLength(1));
  button(r, /^Download · 91/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded all-MiniLM-L6-v2"));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(r.classList.contains("lab-ready")).toBe(true));
  button(r, /^New file$/)[0].click();
  typeInto(r.querySelector<HTMLTextAreaElement>("#lab-text")!, "# Harbor Point\n\n## Keepers\n\nAbigail Thorne kept the light.\n\n## The storm\n\nA storm wrecked the boat shed.\n\nIt was rebuilt in stone.");
  const chunks = r.querySelector("#lab-chunks")!;
  // Cut at blank lines, the two headings are chunks of their own.
  expect(text(chunks)).toContain("6 chunks from 6 paragraphs");
  const heading = r.querySelector<HTMLInputElement>("#lab-cut-heading")!;
  heading.checked = true;
  heading.dispatchEvent(new Event("change"));
  expect(text(chunks)).toContain("3 chunks from 3 paragraphs");
  expect(text(r.querySelector("#lab-cut-hint")!)).toContain("each chunk carries the headings it sits under");
  await vi.waitFor(() => expect(seen).toContain("Harbor Point › The storm\nIt was rebuilt in stone."));
  expect(seen).toContain("Harbor Point › Keepers\nAbigail Thorne kept the light.");
  await vi.waitFor(() => expect([...r.querySelectorAll(".lab-panel-heading")].map(text)).toEqual(["Harbor Point › Keepers", "Harbor Point › The storm", "Harbor Point › The storm"]));
  typeInto(r.querySelector<HTMLInputElement>("#lab-question")!, "Who kept the light?");
  r.querySelector<HTMLButtonElement>("#lab-ask")!.click();
  await vi.waitFor(() => expect(r.querySelector("#lab-prompt")!.textContent).toContain("Harbor Point › Keepers\nAbigail Thorne kept the light."));
  await vi.waitFor(() => expect(r.querySelector<HTMLButtonElement>("#lab-ask")!.disabled).toBe(false));
});

test("hovering a dot lights its panel, and hovering a panel lights its dot", async () => {
  const r = await withSample();
  await askIt(r, "When did the storm wreck the boat shed?");
  const hover = (e: Element) => e.dispatchEvent(new Event("pointerover", { bubbles: true }));
  const litPanels = () => [...r.querySelectorAll<HTMLElement>(".lab-panel.lab-lit")].map((p) => p.dataset.i);
  const litDots = () => [...r.querySelectorAll("#lab-map .lab-pt.lab-lit")].map((g) => g.getAttribute("data-i"));

  hover(r.querySelector('#lab-map .lab-pt[data-i="2"] .lab-map-hit')!);
  expect(litPanels()).toEqual(["2"]);
  expect(litDots()).toEqual(["2"]);
  expect(r.querySelector("#lab-map")!.classList.contains("lab-map-has-lit")).toBe(true);

  hover(r.querySelector('.lab-panel[data-i="5"] .lab-panel-text')!);
  expect(litDots()).toEqual(["5"]);
  expect(litPanels()).toEqual(["5"]);

  r.querySelector("#lab-panels")!.dispatchEvent(new Event("pointerleave"));
  expect(litDots()).toEqual([]);
  expect(litPanels()).toEqual([]);
});

test("clicking a dot pins it and its panel: the strip stays put, and stage 4's list scrolls to the panel only when it's out of sight", async () => {
  const r = await withSample();
  await askIt(r, "When did the storm wreck the boat shed?");
  const strip = r.querySelector<HTMLElement>(".lab-strip")!;
  const stage = r.querySelector<HTMLElement>("#lab-stage-4")!;
  const panelOf = (i: number) => r.querySelector<HTMLElement>(`.lab-panel[data-i="${i}"]`)!;
  // happy-dom lays nothing out: the stage shows 100px to 500px; chunk 5's panel is 600px down it, chunk 2's in sight.
  stage.getBoundingClientRect = () => ({ top: 100, bottom: 500 }) as DOMRect;
  panelOf(5).getBoundingClientRect = () => ({ top: 600, bottom: 700 }) as DOMRect;
  panelOf(2).getBoundingClientRect = () => ({ top: 200, bottom: 300 }) as DOMRect;
  stage.scrollTop = 100;
  // The stage's heading sticks to its top: the panel goes 12px under it.
  Object.defineProperty(stage.querySelector("h2")!, "offsetHeight", { value: 50 });
  const stageScroll = vi.spyOn(stage, "scrollTo").mockImplementation(() => {});
  const stripScroll = vi.spyOn(strip, "scrollTo").mockImplementation(() => {});
  const hit = (i: number) => r.querySelector(`#lab-map .lab-pt[data-i="${i}"] .lab-map-hit`)!;
  const press = (on: Element, x: number) => on.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: x, clientY: 50 }));
  const click = (on: Element, x: number) => on.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: 50 }));
  const pinnedDots = () => [...r.querySelectorAll("#lab-map .lab-pt.lab-pinned")].map((g) => g.getAttribute("data-i"));
  const pinnedPanels = () => [...r.querySelectorAll<HTMLElement>(".lab-panel.lab-pinned")].map((p) => p.dataset.i);

  // A press that moved before it lifted panned the map: it isn't a click on the dot.
  press(hit(5), 100);
  click(hit(5), 130);
  expect(pinnedDots()).toEqual([]);
  expect(stageScroll).not.toHaveBeenCalled();

  press(hit(5), 100);
  click(hit(5), 101);
  expect(pinnedDots()).toEqual(["5"]);
  expect(pinnedPanels()).toEqual(["5"]);
  expect(text(panelOf(5).querySelector(".lab-panel-pin")!)).toBe("Picked on the map");
  expect(stageScroll).toHaveBeenCalledWith({ top: 600 - 100 + 100 - 50 - 12, behavior: "smooth" });

  // A panel that slid under a still pointer doesn't take the light; once the pointer moves, hovering lights as before. The pin stays.
  const litPanels = () => [...r.querySelectorAll<HTMLElement>(".lab-panel.lab-lit")].map((p) => p.dataset.i);
  panelOf(2).dispatchEvent(new Event("pointerover", { bubbles: true }));
  expect(litPanels()).toEqual([]);
  panelOf(2).dispatchEvent(new Event("pointermove", { bubbles: true }));
  panelOf(2).dispatchEvent(new Event("pointerover", { bubbles: true }));
  expect(litPanels()).toEqual(["2"]);
  expect(pinnedPanels()).toEqual(["5"]);

  // A panel already in sight isn't scrolled to. A second click on the pinned dot unpins, and so do the empty map and Esc.
  click(hit(2), 0);
  expect(pinnedDots()).toEqual(["2"]);
  expect(r.querySelectorAll(".lab-panel-pin")).toHaveLength(1);
  expect(stageScroll).toHaveBeenCalledTimes(1);
  click(hit(2), 0);
  expect(pinnedDots()).toEqual([]);
  expect(pinnedPanels()).toEqual([]);
  click(hit(2), 0);
  click(r.querySelector("#lab-map")!, 0);
  expect(pinnedDots()).toEqual([]);
  click(hit(2), 0);
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(pinnedDots()).toEqual([]);
  expect(r.querySelectorAll(".lab-panel-pin")).toHaveLength(0);
  // The strip never moves, and the stage you're on doesn't change.
  expect(stripScroll).not.toHaveBeenCalled();
});

test("at zoom 1 the map's frame is a margin around the outer contour rings, not the farthest dots", async () => {
  const r = await withSample();
  await askIt(r, "When did the storm wreck the boat shed?");
  // Let the dots and the question settle where they belong.
  await new Promise((done) => setTimeout(done, 900));
  const svg = r.querySelector("#lab-map")!;
  const [, , w, h] = svg.getAttribute("viewBox")!.split(" ").map(Number);
  const nums = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  const rings = () => [...svg.querySelectorAll("g.lab-map-relief path")].map((p) => p.getAttribute("d")!);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const d of rings()) nums(d).forEach((v, k) => (k % 2 ? ys : xs).push(v));
  expect(xs.length).toBeGreaterThan(0);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Every ring is inside the margin, and the rings reach it on one axis at least (the fit is tight).
  const slack = 0.2;
  expect(x0).toBeGreaterThanOrEqual(RELIEF_MARGIN - slack);
  expect(y0).toBeGreaterThanOrEqual(RELIEF_MARGIN - slack);
  expect(x1).toBeLessThanOrEqual(w - RELIEF_MARGIN + slack);
  expect(y1).toBeLessThanOrEqual(h - RELIEF_MARGIN + slack);
  expect(Math.min(x0 - RELIEF_MARGIN, w - RELIEF_MARGIN - x1, y0 - RELIEF_MARGIN, h - RELIEF_MARGIN - y1)).toBeLessThan(1);
  // The rings go round the dots, so the dots sit inside them.
  for (const g of svg.querySelectorAll(".lab-pt")) {
    const [x, y] = nums(g.getAttribute("transform")!);
    expect(x).toBeGreaterThan(x0);
    expect(x).toBeLessThan(x1);
    expect(y).toBeGreaterThan(y0);
    expect(y).toBeLessThan(y1);
  }
  // Fitting doesn't feed back into the rings: later frames draw the same ones.
  const settled = rings();
  await new Promise((done) => setTimeout(done, 300));
  expect(rings()).toEqual(settled);
});

test("the map has no axes, and a hovered dot shows a card of where it sits in place of a tooltip", async () => {
  const r = await withSample();
  await askIt(r, "When did the storm wreck the boat shed?");
  const svg = r.querySelector("#lab-map")!;
  expect(svg.querySelectorAll(".lab-map-axis, title")).toHaveLength(1); // only the question's ◆ keeps its title
  expect(svg.querySelector(".lab-map-question title")).not.toBeNull();

  const top = svg.querySelector(".lab-pt-top")!;
  top.querySelector(".lab-map-hit")!.dispatchEvent(new Event("pointermove", { bubbles: true }));
  const card = svg.querySelector(".lab-map-card foreignObject .lab-map-card")!;
  const i = Number(top.getAttribute("data-i"));
  expect(text(card)).toContain(`Chunk ${i + 1}`);
  expect(text(card)).toMatch(/Nearest on the map: \d+, \d+, \d+\./);
  expect(text(card)).toMatch(/Retrieved, #[123]: its score and text are in step 4\./);

  svg.dispatchEvent(new Event("pointerleave"));
  expect(svg.querySelector(".lab-map-card foreignObject")).toBeNull();
});

test("a sample question's Ask puts it in step 4 and asks it", async () => {
  const r = await withSample();
  r.querySelector<HTMLButtonElement>("#lab-sample-prompts .lab-prompt-ask")!.click();
  expect(r.querySelector<HTMLInputElement>("#lab-question")!.value).toBe("When did the storm wreck the boat shed?");
  await vi.waitFor(() => expect(r.querySelectorAll(".lab-panel-top")).toHaveLength(3));
  await vi.waitFor(() => expect(r.querySelector("#lab-map .lab-map-question g")).not.toBeNull());
});

test("Clear empties the question and takes it off the map and the panels, and waits while there's nothing to clear", async () => {
  const r = await withSample();
  const q = r.querySelector<HTMLInputElement>("#lab-question")!;
  const clear = r.querySelector<HTMLButtonElement>("#lab-clear-question")!;
  expect(clear.disabled).toBe(true);
  await askIt(r, "When did the storm wreck the boat shed?");
  expect(r.querySelector("#lab-map .lab-map-q")).not.toBeNull();
  expect(r.querySelectorAll("#lab-map .lab-map-link")).toHaveLength(3);
  expect(clear.disabled).toBe(false);
  clear.click();
  expect(q.value).toBe("");
  expect(r.querySelectorAll(".lab-panel-top")).toHaveLength(0);
  expect(text(r.querySelector(".lab-panels-title")!)).toContain("in file order");
  expect(r.querySelector("#lab-map .lab-map-q")).toBeNull();
  expect(r.querySelectorAll("#lab-map .lab-map-link")).toHaveLength(0);
  expect(clear.disabled).toBe(true);
});

test("the map's zoom buttons: in, out, and Reset view back to every chunk", async () => {
  const r = await withSample();
  const [zin, zout, reset] = ["#lab-zoom-in", "#lab-zoom-out", "#lab-zoom-reset"].map((id) => r.querySelector<HTMLButtonElement>(id)!);
  const level = () => text(r.querySelector("#lab-zoom-level")!);
  const firstDot = () => r.querySelector('#lab-map .lab-pt[data-i="0"]')!.getAttribute("transform");
  // Let the dots settle where they belong before reading one.
  await new Promise((done) => setTimeout(done, 900));
  expect([zout.disabled, reset.disabled, level()]).toEqual([true, true, "1×"]);
  const home = firstDot();
  // Two quick clicks zoom twice, though the first is still gliding.
  zin.click();
  zin.click();
  await vi.waitFor(() => expect([zout.disabled, reset.disabled, level()]).toEqual([false, false, "4×"]));
  expect(firstDot()).not.toBe(home);
  zout.click();
  await vi.waitFor(() => expect(level()).toBe("2×"));
  reset.click();
  // The level reads "1×" a little before the glide ends (it rounds to tenths), so wait for the dot to get home too.
  await vi.waitFor(() => expect([zout.disabled, reset.disabled, level(), firstDot()]).toEqual([true, true, "1×", home]));
  // New chunks start from the whole map again.
  zin.click();
  await vi.waitFor(() => expect(level()).toBe("2×"));
  await useSample(r, 1);
  await vi.waitFor(() => expect(level()).toBe("1×"));
});

test("zooming the map scales its contour lines and keeps the same ones", async () => {
  const r = await withSample();
  const zin = r.querySelector<HTMLButtonElement>("#lab-zoom-in")!;
  const relief = () => r.querySelector("#lab-map g.lab-map-relief")!;
  const rings = () => [...relief().querySelectorAll("path")].map((p) => [p.getAttribute("class"), p.getAttribute("d")]);
  // Let the dots settle where they belong before reading the contours.
  await new Promise((done) => setTimeout(done, 900));
  const home = rings();
  expect(home.length).toBeGreaterThan(1);
  expect(relief().getAttribute("transform")).toBeNull();
  // Zoom all the way in: the same paths, in the same zoom-1 coordinates, only the layer's transform changes.
  for (let k = 1; k < MAP_MAX_ZOOM; k *= 2) zin.click();
  // The level reads "40×" a little before the glide ends (it rounds), so wait for the layer's own scale.
  await vi.waitFor(() => expect(relief().getAttribute("transform")).toMatch(new RegExp(`scale\\(${MAP_MAX_ZOOM}\\)$`)));
  expect(rings()).toEqual(home);
});

test("a wheel over the map never scrolls the page, even zoomed all the way out", async () => {
  const r = await withSample();
  const svg = r.querySelector<SVGSVGElement>(".lab-map svg")!;
  expect(text(r.querySelector("#lab-zoom-level")!)).toBe("1×");
  // happy-dom's SVGPoint can't matrixTransform; without createSVGPoint d3's pointer() uses the bounding box instead.
  Object.defineProperty(svg, "createSVGPoint", { value: undefined });
  // Wheeling out at 1× can't zoom any further; d3-zoom alone would let the page scroll.
  const out = new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true });
  svg.dispatchEvent(out);
  expect(out.defaultPrevented).toBe(true);
});

// ---- the model menus ----
const choice = (r: HTMLElement, id: "gen" | "emb") => r.querySelector<HTMLSelectElement>(`#lab-${id}-choice`)!;
const choose = (r: HTMLElement, id: "gen" | "emb", value: string) => {
  const select = choice(r, id);
  select.value = value;
  select.dispatchEvent(new Event("change"));
};

test("each model's row has a menu of the listed models; choosing one changes its Download, its hf command and the totals", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const options = (id: "gen" | "emb") => [...choice(r, id).options].map((o) => [o.value, text(o)]);
  expect(options("gen")).toEqual(GENERATORS.map((s) => [s.id, expect.stringContaining(s.name)]));
  expect(options("emb")).toEqual(EMBEDDERS.map((s) => [s.id, expect.stringContaining(s.name)]));
  expect(options("gen")[0][1]).toBe("Qwen3 0.6B · 578.9 MB");
  expect([choice(r, "gen").value, choice(r, "emb").value]).toEqual(["qwen3-0.6b", "all-minilm-l6-v2"]);
  await vi.waitFor(() => expect(button(r, /^Download · 578/)).toHaveLength(1));

  choose(r, "gen", "smollm2-360m");
  await vi.waitFor(() => expect(button(r, /^Download · 274\.8 MB$/)).toHaveLength(1));
  expect(text(r)).toContain('hf download HuggingFaceTB/SmolLM2-360M-Instruct --revision a10cc1512eabd3dde888204e902eca88bddb4951 --include "*.json" --include "onnx/model_q4f16.onnx*" --local-dir ~/Downloads/smollm2-360m');
  expect(text(r)).not.toContain("hf download onnx-community/Qwen3-0.6B-ONNX");
  // 274.8 MB and 91.1 MB.
  expect(text(r)).toContain("about 366 MB in all");
});

test("the menus remember the reader's choice on the next visit", async () => {
  const fake = fakeRuntime();
  let r = await mounted(fake.runtime);
  choose(r, "emb", "bge-small-en-v1.5");
  r.remove();
  r = await mounted(fake.runtime);
  expect(choice(r, "emb").value).toBe("bge-small-en-v1.5");
  await vi.waitFor(() => expect(button(r, /^Download · 133\.8 MB$/)).toHaveLength(1));
});

test("a chosen model downloads into its own folder and loads at its own dtype, beside the one stored before", async () => {
  const { runtime, loaded, loadedSpecs, stored } = fakeRuntime();
  const r = await mounted(runtime);
  await vi.waitFor(() => expect(button(r, /^Download · 578/)).toHaveLength(1));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded Qwen3 0.6B"));
  choose(r, "gen", "smollm2-360m");
  await vi.waitFor(() => expect(button(r, /^Download · 274/)).toHaveLength(1));
  button(r, /^Download · 274/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded SmolLM2 360M Instruct"));
  expect(loaded).toEqual(["qwen3-0.6b", "smollm2-360m"]);
  expect(loadedSpecs.map((s) => [s.id, s.dtype])).toEqual([
    ["qwen3-0.6b", "q4f16"],
    ["smollm2-360m", "q4f16"],
  ]);
  expect([...stored.keys()].map((s) => s.id)).toEqual(["qwen3-0.6b", "smollm2-360m"]);
  // Back to the first: it's stored, so it loads without the network.
  choose(r, "gen", "qwen3-0.6b");
  await vi.waitFor(() => expect(button(r, /^Load · 578/)).toHaveLength(1));
});

/** Picks a model folder for step `id`: each file's size, and its text for the few the Lab reads. */
function pickModelFolder(r: HTMLElement, id: "gen" | "emb", folderName: string, files: Record<string, number | string>): void {
  const input = r.querySelector<HTMLInputElement>(`#lab-${id}-folder`)!;
  const picked = Object.entries(files).map(([path, body]) => {
    const file = new File([typeof body === "string" ? body : new Uint8Array(body)], path.split("/").pop()!);
    Object.defineProperty(file, "webkitRelativePath", { value: `${folderName}/${path}` });
    return file;
  });
  Object.defineProperty(input, "files", { value: picked });
  input.dispatchEvent(new Event("change"));
}

test("any model folder from disk loads, not only the listed ones, at the dtype it has", async () => {
  const { runtime, loaded, loadedSpecs } = fakeRuntime();
  const r = await mounted(runtime);
  pickModelFolder(r, "gen", "lfm2-350m", {
    "config.json": "{}",
    "tokenizer.json": "{}",
    "tokenizer_config.json": JSON.stringify({ chat_template: "{{ messages }}" }),
    "onnx/model_q4f16.onnx": 10,
    "onnx/model_q4f16.onnx_data": 20,
  });
  await vi.waitFor(() => expect(text(r)).toContain('Loaded "lfm2-350m" from your disk'));
  expect(loaded).toEqual(["lfm2-350m"]);
  expect(loadedSpecs[0]).toMatchObject({ id: "other", dtype: "q4f16" });
  expect(text(r.querySelector("#lab-gen-check")!)).toContain("onnx/model_q4f16.onnx_data");
});

test("an embedder folder's list says which pooling and labels it loads with, and where they came from", async () => {
  const { runtime } = fakeRuntime();
  const r = await mounted(runtime);
  pickModelFolder(r, "emb", "bge-old", { "config.json": "{}", "tokenizer.json": "{}", "tokenizer_config.json": "{}", "onnx/model.onnx": 10 });
  await vi.waitFor(() => expect(text(r)).toContain('Loaded "bge-old" from your disk'));
  const check = text(r.querySelector("#lab-emb-check")!);
  expect(check).toContain("Pooling: the mean of every token, a guess: the folder has no 1_Pooling/config.json. If the guess is wrong, retrieval finds worse chunks.");
  expect(check).toContain("Labels: none, a guess: the folder has no config_sentence_transformers.json. If the guess is wrong, retrieval finds worse chunks.");
});

test("a generator folder without a chat template says why it can't load", async () => {
  const { runtime, loaded } = fakeRuntime();
  const r = await mounted(runtime);
  pickModelFolder(r, "gen", "base", { "config.json": "{}", "tokenizer.json": "{}", "tokenizer_config.json": "{}", "onnx/model_q4f16.onnx": 10 });
  await vi.waitFor(() => expect(text(r.querySelector("#lab-gen-status")!)).toMatch(/no chat template/));
  expect(loaded).toEqual([]);
});

test("the embedder's labels go before the chunks and the question, and the map says how many numbers it gives", async () => {
  const { runtime } = fakeRuntime();
  const seen: string[] = [];
  runtime.loadEmbedder = async () => ({ embed: async (ts) => (seen.push(...ts), ts.map((t) => new Float32Array([t.length % 7, t.length % 5, t.length % 3, 1]))), dispose: async () => {} });
  const r = await mounted(runtime);
  choose(r, "emb", "multilingual-e5-small");
  choose(r, "gen", "smollm2-360m");
  await vi.waitFor(() => expect(button(r, /^Download · 487/)).toHaveLength(1));
  button(r, /^Download · 487/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded multilingual-e5-small"));
  button(r, /^Download · 274/)[0].click();
  await vi.waitFor(() => expect(r.classList.contains("lab-ready")).toBe(true));
  await useSample(r, 0);
  await vi.waitFor(() => expect(seen.length).toBeGreaterThan(3));
  expect(seen.every((t) => t.startsWith("passage: "))).toBe(true);
  await vi.waitFor(() => expect(text(r.querySelector("#lab-map-help")!)).toContain("turns each chunk into 4 numbers"));
  typeInto(r.querySelector<HTMLInputElement>("#lab-question")!, "Who kept the light?");
  r.querySelector<HTMLButtonElement>("#lab-ask")!.click();
  await vi.waitFor(() => expect(seen).toContain("query: Who kept the light?"));
});

test("while the Lab answers, no model can be loaded, swapped or removed: that would pull the model out from under the run", async () => {
  const { runtime } = fakeRuntime();
  // The first answer waits until the test lets it finish; the second is written at once.
  let finish = () => {};
  let held = false;
  const base = runtime.loadGenerator;
  runtime.loadGenerator = async (...args) => ({
    ...(await base(...args)),
    generate: (_m, on) =>
      new Promise<void>((resolve) => {
        on.token();
        on.text("Partly");
        if (held) return resolve();
        held = true;
        finish = resolve;
      }),
  });
  const r = await mounted(runtime);
  await vi.waitFor(() => expect(button(r, /^Download · 578/)).toHaveLength(1));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(button(r, /^Download · 91/)).toHaveLength(1));
  button(r, /^Download · 91/)[0].click();
  await vi.waitFor(() => expect(r.classList.contains("lab-ready")).toBe(true));
  await useSample(r, 0);
  typeInto(r.querySelector<HTMLInputElement>("#lab-question")!, "Who kept the light?");
  r.querySelector<HTMLButtonElement>("#lab-ask")!.click();
  await vi.waitFor(() => expect(text(r.querySelector("#lab-answer")!)).toBe("Partly"));
  const controls = (id: "gen" | "emb") => ["choice", "download", "remove", "folder"].map((c) => r.querySelector<HTMLInputElement>(`#lab-${id}-${c}`)!.disabled);
  expect([...controls("gen"), ...controls("emb")]).toEqual(Array(8).fill(true));
  finish();
  await vi.waitFor(() => expect(controls("gen")[0]).toBe(false));
  expect(controls("emb")[0]).toBe(false);
});

test("a menu switch to a stored model offers nothing until the Lab has read what's stored", async () => {
  const fake = fakeRuntime();
  const r = await mounted(fake.runtime);
  choose(r, "gen", "smollm2-360m");
  await vi.waitFor(() => expect(button(r, /^Download · 274/)).toHaveLength(1));
  button(r, /^Download · 274/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded SmolLM2 360M Instruct"));
  // Another model in use, so SmolLM2's Load is on offer.
  choose(r, "gen", "qwen3-0.6b");
  await vi.waitFor(() => expect(button(r, /^Download · 578/)).toHaveLength(1));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded Qwen3 0.6B"));
  // A slow read of the storage: until it answers, the button can't be pressed.
  let answer = () => {};
  const list = fake.runtime.store.list;
  fake.runtime.store.list = (spec) => new Promise((resolve) => (answer = () => resolve(list(spec))));
  choose(r, "gen", "smollm2-360m");
  const dl = r.querySelector<HTMLButtonElement>("#lab-gen-download")!;
  expect(dl.disabled).toBe(true);
  answer();
  await vi.waitFor(() => expect(text(dl)).toBe("Load · 274.8 MB"));
  expect(dl.disabled).toBe(false);
});

test("under each menu, a blurb says what the chosen model is and how big", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const about = (id: "gen" | "emb") => text(r.querySelector(`#lab-${id}-about`)!);
  expect(about("gen")).toMatch(/^0\.6 billion parameters\. .*Qwen3/);
  expect(about("emb")).toMatch(/^23 million parameters\./);
  choose(r, "gen", "gemma3-1b");
  expect(about("gen")).toMatch(/^1 billion parameters\. .*Google/);
  choose(r, "emb", "nomic-embed-v1.5");
  expect(about("emb")).toMatch(/^137 million parameters\. .*Nomic/);
});

/** Stage 1's download hint, with the two chosen models' size in all. */
const hubHint = (total: string) => `Recommended: download both from Hugging Face, about ${total} in all. Nothing downloads until you press a button. A model stays in this browser until you press its Remove.`;

test("stage 1's download hint says where the files come from once, with the chosen models' size in all, without repo names", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const hint = () => text(r.querySelector(".lab-models > .lab-hint")!).trim();
  expect(hint()).toBe(hubHint("670 MB"));
  choose(r, "gen", "gemma3-1b");
  expect(hint()).toBe(hubHint(aboutSize(modelSize(GENERATORS.find((g) => g.id === "gemma3-1b")!) + modelSize(EMBEDDER))));
  expect(hint()).not.toBe(hubHint("670 MB"));
});

test("the download hint adds the memory warning for the chosen generator on a device that reports little memory", async () => {
  const r = await mounted(fakeRuntime({ deviceMemory: 2 }).runtime);
  const hint = () => text(r.querySelector(".lab-models > .lab-hint")!).trim();
  expect(hint()).toBe(`${hubHint("670 MB")} This device reports 2 GB of memory. The download may finish but the load fail: the generator needs about 1 GB free for the GPU.`);
  choose(r, "gen", "gemma3-1b");
  expect(hint()).toMatch(/needs about 1\.5 GB free/);
});

test("closing What this is keeps it closed on the next visit, and opening it again undoes that", async () => {
  const intro = (r: HTMLElement) => r.querySelector<HTMLDetailsElement>("details.lab-intro")!;
  const set = (r: HTMLElement, open: boolean) => {
    intro(r).open = open;
    intro(r).dispatchEvent(new Event("toggle"));
  };
  const first = await mounted(fakeRuntime().runtime);
  expect(intro(first).open).toBe(true);
  set(first, false);
  first.remove();
  const second = await mounted(fakeRuntime().runtime);
  expect(intro(second).open).toBe(false);
  set(second, true);
  second.remove();
  expect(intro(await mounted(fakeRuntime().runtime)).open).toBe(true);
});
