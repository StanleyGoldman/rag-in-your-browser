// PROTOTYPE, throw away. Question: the map's axes are hard to read; can its
// contour regions say something on hover; should the file legend light its
// file's dots; how should stage 2's sample prompts stand out, each with a
// small button that asks it? Three variants (variants.ts) on the real Lab,
// switched by ?variant=A|B|C, the bar at the bottom, or the ← → keys.
// The legend hover is one behaviour in all three.
//
// Runs on the tests' fake runtime with a real embedder (all-MiniLM-L6-v2 on
// WASM, from ~/Downloads/all-minilm-l6-v2), drives stage 1 and loads the
// garden sample by itself (?sample=one for the lighthouse; ?ask=1 to ask its
// first prompt too). Start it with `node prototype/map-hints/build.mjs`.
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import { mount } from "../../src/lab";
import { fakeRuntime } from "../../src/fake-runtime";
import { rows } from "../../src/logic";
import { regionAt, svgOf, toSvg } from "./read";
import { VARIANTS, type Attached, type Ctx, type Part } from "./variants";

const params = new URLSearchParams(location.search);
let current = Math.max(0, VARIANTS.findIndex((v) => v.key === params.get("variant")));

async function realEmbedder() {
  const here = (p: string) => new URL(p, location.href).href;
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  // A path, not a URL: Transformers.js checks for the tokenizer only at a local path.
  env.localModelPath = new URL("./models/", location.href).pathname;
  env.useBrowserCache = false;
  env.useWasmCache = false;
  env.backends.onnx.wasm!.wasmPaths = { wasm: here("./ort/ort-wasm-simd-threaded.asyncify.wasm"), mjs: here("./ort/ort-wasm-simd-threaded.asyncify.js") };
  const p = (await pipeline("feature-extraction", "all-minilm-l6-v2", { device: "wasm", dtype: "fp32" })) as FeatureExtractionPipeline;
  return {
    async embed(texts: string[]) {
      const out = await p(texts, { pooling: "mean", normalize: true });
      return rows(out.data as Float32Array, out.dims[out.dims.length - 1]);
    },
    dispose: () => p.dispose(),
  };
}

const root = document.getElementById("lab")!;
void mount(root, fakeRuntime({ loadEmbedder: async () => realEmbedder() }).runtime);

const until = async <T>(get: () => T | null | undefined | false, what: string): Promise<T> => {
  for (let k = 0; k < 1200; k++) {
    const v = get();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${what}`);
};
const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`);

// ---- what the variants share ----
const sheet = new CSSStyleSheet();
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
let owned: Element[] = [];

/** Keeps the prototype's layers where they belong as the map adds its own: a region just above the relief, labels on top. */
function place(svg: SVGSVGElement) {
  const relief = svg.querySelector(".lab-map-relief");
  for (const g of owned) {
    if (!(g instanceof SVGGElement)) continue;
    // The map's clear() empties the svg, taking these with it.
    if (g.parentNode !== svg) svg.append(g);
    if (g.dataset.top) {
      if (g.nextElementSibling && !g.nextElementSibling.classList.contains("proto-layer")) svg.append(g);
    } else if (relief && g.previousElementSibling !== relief) relief.after(g);
  }
}

function makeCtx(svg: SVGSVGElement): Ctx {
  const figure = svg.closest<HTMLElement>("figure")!;
  return {
    root,
    svg,
    figure,
    layer(name, top) {
      const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
      g.setAttribute("class", `proto-layer ${name}`);
      if (top) g.dataset.top = "1";
      svg.append(g);
      owned.push(g);
      place(svg);
      return g;
    },
    slot(name) {
      const d = document.createElement("div");
      d.className = `proto-slot ${name}`;
      $("lab-map-legend")!.before(d);
      owned.push(d);
      return d;
    },
    dim(members) {
      svg.classList.toggle("proto-dim", members !== null);
      sheet.replaceSync(members ? `#lab-map.proto-dim .lab-pt:is(${members.map((i) => `[data-i="${i}"]`).join(",") || "[data-none]"}) .lab-map-dot { fill-opacity: 1; r: 5; }` : "");
    },
    ask(text) {
      const q = $<HTMLInputElement>("lab-question")!;
      q.value = text;
      q.dispatchEvent(new Event("input", { bubbles: true }));
      const ask = $<HTMLButtonElement>("lab-ask")!;
      if (ask.disabled) return q.focus();
      ask.click();
      // Then to stage 3, with the map in view, so the question's ◆ is seen landing. Started a
      // frame later: the Ask handler's own DOM changes cancel a smooth scroll begun before it.
      // Stage 3 scrolls to its map at once (it's off screen), then the strip glides to it;
      // a smooth scroll inside the stage would cancel the strip's in Chrome.
      requestAnimationFrame(() => {
        const stage = $("lab-stage-3")!;
        const strip = stage.parentElement!;
        stage.scrollBy({ top: figure.getBoundingClientRect().top - stage.getBoundingClientRect().top - 12 });
        strip.scrollTo({ left: stage.offsetLeft - $("lab-stage-1")!.offsetLeft, behavior: "smooth" });
      });
    },
  };
}

let ctx: Ctx;
let live: Attached;
let lastPrompts: Part[] | null = null;
// True while a variant writes stage 2's hint, so the watcher below doesn't take that for the Lab's.
let mine = false;
function showPrompts() {
  if (!lastPrompts) return;
  mine = true;
  live.prompts($("lab-file-status")!, lastPrompts);
  queueMicrotask(() => (mine = false));
}

function attach() {
  for (const el of owned) el.remove();
  owned = [];
  ctx.dim(null);
  document.documentElement.dataset.variant = VARIANTS[current].key;
  live = VARIANTS[current].attach(ctx);
  live.mapChanged?.();
  showPrompts();
}

/** Splits the sample's hint at its quoted questions. */
function parts(text: string): Part[] {
  return text.split(/"([^"]+)"/).map((t, k) => ({ text: t, prompt: k % 2 === 1 }));
}

function wire(svg: SVGSVGElement) {
  // A region on hover: the innermost contour under the pointer, unless over a dot or dragging.
  svg.addEventListener("pointermove", (e) => {
    const dot = (e.target as Element).closest("[data-i]");
    if (e.buttons) {
      live.dot?.(null, null);
      return live.region(null, null);
    }
    if (dot) {
      live.region(null, null);
      return live.dot?.(Number(dot.getAttribute("data-i")), { x: e.clientX, y: e.clientY });
    }
    live.dot?.(null, null);
    place(svg);
    live.region(regionAt(root, svg, toSvg(svg, e)), { x: e.clientX, y: e.clientY });
  });
  svg.addEventListener("pointerleave", () => {
    live.region(null, null);
    live.dot?.(null, null);
  });
  svg.addEventListener("wheel", () => live.region(null, null), { passive: true });

  // The map redraws (glides, zooms, a new question): let the variant relabel, once a frame at most.
  let queued = false;
  new MutationObserver((ms) => {
    if (queued || ms.every((m) => (m.target as Element).closest?.(".proto-layer"))) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      place(svg);
      live.mapChanged?.();
    });
  }).observe(svg, { subtree: true, childList: true, attributes: true, attributeFilter: ["transform", "d"] });

  // The legend: hovering a file lights its dots and fades the rest; hovering a dot lights its file in the legend.
  const legend = $("lab-map-legend")!;
  const fileOf = (el: Element | null) => el?.querySelector(".lab-swatch")?.getAttribute("class")?.match(/lab-file-\d+/)?.[0] ?? null;
  const showFile = (cls: string | null) => {
    svg.dataset.protoFile = cls ?? "";
    for (const li of legend.children) li.classList.toggle("proto-legend-on", cls !== null && fileOf(li) === cls);
    legend.classList.toggle("proto-legend-any", cls !== null);
  };
  legend.addEventListener("pointerover", (e) => showFile(fileOf((e.target as Element).closest("li"))));
  legend.addEventListener("pointerleave", () => showFile(null));
  svg.addEventListener("pointerleave", () => showFile(null));
  svg.addEventListener("pointerover", (e) => {
    const g = (e.target as Element).closest(".lab-pt");
    const cls = g?.getAttribute("class")?.match(/lab-file-\d+/)?.[0] ?? null;
    for (const li of legend.children) li.classList.toggle("proto-legend-on", cls !== null && fileOf(li) === cls);
    legend.classList.toggle("proto-legend-any", cls !== null);
  });

  // Stage 2's hint: re-rendered by the variant whenever the Lab writes quoted questions into it.
  const status = $("lab-file-status")!;
  new MutationObserver(() => {
    if (mine) return;
    const text = status.textContent ?? "";
    if (!text.includes('"')) return void (lastPrompts = null);
    lastPrompts = parts(text);
    showPrompts();
  }).observe(status, { childList: true, characterData: true, subtree: true });
}

function switcher() {
  const bar = document.createElement("div");
  bar.className = "proto-bar";
  bar.innerHTML = `<button type="button" data-d="-1" aria-label="Previous variant">←</button><span></span><button type="button" data-d="1" aria-label="Next variant">→</button>`;
  // Inside #lab, where the --lab-* colours exist.
  root.append(bar);
  const label = bar.querySelector("span")!;
  const show = () => {
    label.textContent = `${VARIANTS[current].key}: ${VARIANTS[current].name}`;
    const u = new URL(location.href);
    u.searchParams.set("variant", VARIANTS[current].key);
    history.replaceState(null, "", u);
    attach();
  };
  const step = (d: number) => {
    current = (current + d + VARIANTS.length) % VARIANTS.length;
    show();
  };
  bar.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-d]");
    if (b) step(Number(b.dataset.d));
  });
  addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
  });
  show();
}

(async () => {
  const svg = await until(() => root.querySelector<SVGSVGElement>("#lab-map") && svgOf(root), "the map");
  ctx = makeCtx(svg);
  wire(svg);
  switcher();
  const emb = await until(() => $<HTMLSelectElement>("lab-emb-choice"), "the embedder menu");
  emb.value = "all-minilm-l6-v2";
  emb.dispatchEvent(new Event("change", { bubbles: true }));
  (await until(() => !$<HTMLButtonElement>("lab-gen-download")?.disabled && $<HTMLButtonElement>("lab-gen-download"), "generator download")).click();
  (await until(() => !$<HTMLButtonElement>("lab-emb-download")?.disabled && $<HTMLButtonElement>("lab-emb-download"), "embedder download")).click();
  (await until(() => $<HTMLButtonElement>(params.get("sample") === "one" ? "lab-sample" : "lab-sample-many"), "the sample button")).click();
  if (params.get("ask") === "1") {
    await until(() => root.querySelector("#lab-panels [data-i]"), "the chunk panels");
    root.querySelector<HTMLButtonElement>("#lab-file-status button")?.click();
  }
})();
