// Mounting the Lab with a fake runtime: no GPU, no network, no real storage.
// The tests read only what mount() draws and what it hands the runtime.
import { afterEach, expect, test, vi } from "vitest";
import { fakeRuntime } from "./fake-runtime";
import { mount } from "./lab";
import { GENERATOR } from "./logic";
import type { Runtime } from "./runtime";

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
  // Six numbered stages on one sideways strip, the models first; a pill in the header for each.
  const stages = ["1 Models", "2 Your text", "3 Chunks", "4 Ask and retrieve", "5 With retrieval", "6 The model alone"];
  expect([...r.querySelectorAll(".lab-strip > .lab-step > h2")].map(text)).toEqual(stages);
  expect([...r.querySelectorAll("nav .lab-pill")].map(text)).toEqual(stages);
  const all = text(r);
  // The desktop and phone note.
  expect(all).toContain("Best on a desktop");
  expect(all).toContain("about 670 MB in all");
  // The phone note stays in sight, in stage 1, not behind a closed <details>.
  const desktop = r.querySelector(".lab-desktop")!;
  expect(desktop.closest("#lab-stage-1")).not.toBeNull();
  expect(desktop.closest("details")).toBeNull();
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

test("stage 1 holds both models in one panel: the download first, said once, then one folder section, collapsed", async () => {
  const r = await mounted(fakeRuntime().runtime);
  await vi.waitFor(() => expect(button(r, /^Download · /)).toHaveLength(2));
  const downloads = button(r, /^Download · /);
  expect(downloads.map(text)).toEqual(["Download · 578.9 MB", "Download · 91.1 MB"]);
  // Each button names its model, since both rows read "Download".
  expect(downloads.map((b) => text(r.querySelector(`#${b.getAttribute("aria-describedby")}`)!))).toEqual(["1a. The generator", "1b. The embedder"]);
  // Where the files come from, and on what terms, is said once for both.
  const panel = r.querySelector(".lab-models")!;
  expect(text(panel).match(/sees your IP address/g)).toHaveLength(1);
  expect(text(panel)).toMatch(/recommended/i);
  // One folder section for both pickers, after the downloads, closed.
  const folders = [...r.querySelectorAll<HTMLInputElement>("input[type=file][webkitdirectory]")];
  expect(folders).toHaveLength(2);
  const details = new Set(folders.map((f) => f.closest("details")));
  expect(details.size).toBe(1);
  const [section] = details;
  expect(section!.open).toBe(false);
  expect(text(section!.querySelector("summary")!)).toMatch(/already have/i);
  for (const d of downloads) expect(d.compareDocumentPosition(section!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The hf commands are behind the folder path too.
  for (const code of [...r.querySelectorAll("code")].filter((c) => text(c).startsWith("hf download"))) expect(code.closest("details")?.open).toBe(false);
});

test("stage 3 shows the map first, the chunking controls under it", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const stage = r.querySelector("#lab-stage-3")!;
  expect(stage.classList.contains("lab-stage-chunks")).toBe(true);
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
  expect(configured).toHaveLength(0);
});

test("pressing Download stores the generator and loads it from the browser's storage", async () => {
  const { runtime, loaded } = fakeRuntime();
  const r = await mounted(runtime);
  await vi.waitFor(() => expect(button(r, /^Download · 578/)).toHaveLength(1));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded the generator from the download, now in this browser's storage"));
  expect(loaded).toEqual([GENERATOR.folder]);
});

test("once both models load, stage 1 is marked done and the strip moves on to stage 2", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const strip = r.querySelector<HTMLElement>(".lab-strip")!;
  const moves: unknown[] = [];
  strip.scrollTo = ((to: unknown) => void moves.push(to)) as typeof strip.scrollTo;
  await vi.waitFor(() => expect(button(r, /^Download · /)).toHaveLength(2));
  button(r, /^Download · 578/)[0].click();
  await vi.waitFor(() => expect(text(r)).toContain("Loaded the generator from the download"));
  // One model isn't enough: the strip stays on stage 1.
  expect(moves).toEqual([]);
  expect(r.classList.contains("lab-ready")).toBe(false);
  button(r, /^Download · 91/)[0].click();
  await vi.waitFor(() => expect(r.classList.contains("lab-ready")).toBe(true));
  expect(moves).toHaveLength(1);
  expect(text(r.querySelector("#lab-ask-hint")!)).toBe("Add some text to ask about (step 2).");
});

test("a stage's pill scrolls the strip to it, leaving the page's URL alone", async () => {
  const r = await mounted(fakeRuntime().runtime);
  const strip = r.querySelector<HTMLElement>(".lab-strip")!;
  const moves: unknown[] = [];
  strip.scrollTo = ((to: unknown) => void moves.push(to)) as typeof strip.scrollTo;
  const pill = [...r.querySelectorAll<HTMLAnchorElement>(".lab-pill")].find((a) => text(a) === "4 Ask and retrieve")!;
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  pill.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  expect(moves).toHaveLength(1);
});
