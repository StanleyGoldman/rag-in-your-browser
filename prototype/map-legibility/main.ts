// PROTOTYPE, throw away. Two questions about the map in stage 3, each with
// its own row in the bar at the bottom (and its own URL parameter):
//
//   ?labels=  The place names over the regions, and the name shown when a
//             region is hovered, are hard to read. How should they look?
//     0 Now     what main does today
//     A Ink     same places; dark upright text, thick halo, and the hovered region washed white under its name
//     B Tags    each name on a solid plate; the hovered region's name on a dark plate outside its ring, never over its dots
//     C Docked  letters on the map and a key under it; the hovered region's name in a fixed line above the map
//
//   ?pick=    Clicking a dot glides to stage 4, where the pointer lands on
//             some other panel and lights that one. What should a click do?
//     0 Now     glide to stage 4; the panel is lit only until the pointer moves
//     A Drawer  stay on the map; the dot is pinned and its panel opens in a drawer over the map's far side
//     B Pinned  glide to stage 4 as now, but the panel stays pinned and marked, and other panels don't light until the pointer moves
//     C Popover stay on the map; the dot is pinned and a small card with its text opens beside it
//     D Pinned, no glide  B without the strip moving: the dot and its panel are pinned, and only stage 4's own list scrolls to the panel
//
// ← → switch labels, [ ] switch pick. Esc or a click on empty map unpins.
//
// Runs on the tests' fake runtime with a real embedder (all-MiniLM-L6-v2 on
// WASM, from ~/Downloads/all-minilm-l6-v2) and the real sample gists from
// GitHub, drives stage 1, loads the GTA VI sample (?sample=N for another) and
// asks its first question. Nothing in src/ is changed: the variants are laid
// over the real map. Start it with `make prototype`.
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import { mount } from "../../src/lab";
import { fakeRuntime } from "../../src/fake-runtime";
import { rows } from "../../src/logic";

const LABELS = [
  { key: "0", name: "Now" },
  { key: "A", name: "Ink: dark text, washed region" },
  { key: "B", name: "Tags: solid plates, name outside the ring" },
  { key: "C", name: "Docked: letters + key, name above the map" },
];
const PICKS = [
  { key: "0", name: "Now: glide to step 4" },
  { key: "A", name: "Drawer: stay, panel opens over the map" },
  { key: "B", name: "Pinned: glide, panel stays marked" },
  { key: "C", name: "Popover: stay, card beside the dot" },
  { key: "D", name: "Pinned, no glide: step 4 marks it in place" },
];
const params = new URLSearchParams(location.search);
const at = (list: { key: string }[], v: string | null) => Math.max(0, list.findIndex((x) => x.key === v));
let labels = at(LABELS, params.get("labels") ?? "A");
let pick = at(PICKS, params.get("pick") ?? "D");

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
const fake = fakeRuntime({ loadEmbedder: async () => realEmbedder() }).runtime;
const github = /^https:\/\/(api\.github\.com|gist\.githubusercontent\.com)\//;
void mount(root, { ...fake, fetch: (input, init) => (github.test(String(input)) ? fetch(input, init) : fake.fetch(input, init)) });

const until = async <T>(get: () => T | null | undefined | false, what: string): Promise<T> => {
  for (let k = 0; k < 1200; k++) {
    const v = get();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${what}`);
};
const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`);

const NS = "http://www.w3.org/2000/svg";
const s = (tag: string, attrs: Record<string, string | number>, text?: string) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

let svg: SVGSVGElement;
let figure: HTMLElement;
let layer: SVGGElement;
let dock: HTMLElement;
let key: HTMLElement;
let reader: HTMLElement;
let readerFor = "";
let picked: number | null = null;
const sheet = new CSSStyleSheet();
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

/** A client rectangle in the svg's own (viewBox) coordinates. */
function inSvg(r: DOMRect) {
  const m = svg.getScreenCTM()!.inverse();
  const a = new DOMPoint(r.left, r.top).matrixTransform(m);
  const b = new DOMPoint(r.right, r.bottom).matrixTransform(m);
  return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
}

/** Lines of text on a plate, centred on (cx, top of the plate at y). Returns the group and its size. */
function plate(cls: string, lines: string[]) {
  const g = s("g", { class: `proto-plate ${cls}` }) as SVGGElement;
  const t = s("text", { x: 0, y: 0, "text-anchor": "middle" }) as SVGTextElement;
  lines.forEach((l, k) => t.append(s("tspan", { x: 0, dy: k ? 15 : 0, class: k ? "proto-plate-sub" : "" }, l)));
  g.append(t);
  layer.append(g);
  const b = t.getBBox();
  const box = { x: b.x - 8, y: b.y - 4, w: b.width + 16, h: b.height + 8 };
  g.insertBefore(s("rect", { x: box.x, y: box.y, width: box.w, height: box.h, rx: 4 }), t);
  return { g, box };
}

// ---- labels ----
function drawLabels() {
  const v = LABELS[labels].key;
  const [W, H] = [svg.viewBox.baseVal.width, svg.viewBox.baseVal.height];
  const names = [...svg.querySelectorAll<SVGTextElement>(".lab-map-names .lab-map-name")];
  const hoverText = svg.querySelector(".lab-map-area-name");
  const hover = hoverText ? [...hoverText.querySelectorAll("tspan")].map((t) => t.textContent ?? "") : null;
  const ring = svg.querySelector<SVGPathElement>(".lab-map-area-ring");

  dock.hidden = v !== "C";
  key.hidden = v !== "C";
  if (v === "B") {
    for (const n of names) {
      if (n.classList.contains("lab-map-name-hidden")) continue;
      const { g, box } = plate("proto-name", [n.textContent ?? ""]);
      const x = clamp(Number(n.getAttribute("x")), box.w / 2 + 3, W - box.w / 2 - 3);
      g.setAttribute("transform", `translate(${x.toFixed(1)},${Number(n.getAttribute("y")).toFixed(1)})`);
    }
    if (hover && ring) {
      const r = inSvg(ring.getBoundingClientRect());
      const { g, box } = plate("proto-hover", hover);
      const cx = clamp((r.x0 + r.x1) / 2, box.w / 2 + 4, W - box.w / 2 - 4);
      // Above the ring; under it when there's no room above; inside its top when it fills the map.
      let top = r.y0 - box.h - 9;
      let tip = r.y0;
      if (top < 4) {
        top = r.y1 + 9;
        tip = r.y1;
      }
      if (top + box.h > H - 4) {
        top = 6;
        tip = -1;
      }
      g.setAttribute("transform", `translate(${cx.toFixed(1)},${(top - box.y).toFixed(1)})`);
      if (tip >= 0) layer.insertBefore(s("line", { class: "proto-leader", x1: cx, x2: cx, y1: tip < top ? top : top + box.h, y2: tip }), g);
    }
  }
  if (v === "C") {
    const entries = names.map((n, k) => ({ n, letter: String.fromCharCode(65 + k), on: n.classList.contains("lab-map-name-hidden") }));
    for (const e of entries) {
      const g = s("g", { class: `proto-badge${e.on ? " proto-badge-on" : ""}`, transform: `translate(${e.n.getAttribute("x")},${Number(e.n.getAttribute("y")) + 4})` });
      g.append(s("circle", { r: 9 }), s("text", { y: 4, "text-anchor": "middle" }, e.letter));
      layer.append(g);
    }
    const sig = entries.map((e) => `${e.letter}${e.n.textContent}${e.on}`).join("|");
    if (key.dataset.sig !== sig) {
      key.dataset.sig = sig;
      key.replaceChildren(
        ...entries.map((e) => {
          const li = h("span", `proto-key-item${e.on ? " proto-key-on" : ""}`);
          li.append(h("b", "", e.letter), ` ${(e.n.textContent ?? "").toLowerCase()}`);
          return li;
        }),
      );
    }
    const sig2 = hover ? hover.join("|") : "";
    if (dock.dataset.sig !== sig2) {
      dock.dataset.sig = sig2;
      dock.replaceChildren(...(hover ? [h("strong", "", hover[0]), h("span", "", hover[1] ?? "")] : [h("span", "proto-dock-idle", "Hover an area of the map to see what it holds")]));
    }
  }
}

// ---- pick ----
const panelOf = (i: number) => root.querySelector<HTMLElement>(`#lab-panels .lab-panel[data-i="${i}"]`);
const dotOf = (i: number) => svg.querySelector<SVGGElement>(`.lab-pt[data-i="${i}"]`);
let bypass = false;
/** Since the last pick: has the pointer really moved over the panels? Until then a scroll under a still pointer lights nothing. */
let movedOverPanels = true;

function setPicked(i: number | null) {
  picked = i;
  movedOverPanels = i === null;
  const n = i;
  sheet.replaceSync(
    n === null
      ? ""
      : `#lab-map .lab-pt:not([data-i="${n}"]) .lab-map-dot { fill-opacity: 0.35; }
#lab-map .lab-pt[data-i="${n}"] .lab-map-dot { fill-opacity: 1; r: 6.5px; fill: var(--lab-question); stroke-width: 2; }
#lab-map .lab-pt[data-i="${n}"] .lab-map-ring { stroke: var(--lab-question); stroke-opacity: 1; stroke-width: 2.5; r: 12px; }
#lab-map .lab-pt[data-i="${n}"] .lab-map-cross { stroke: var(--lab-question); stroke-opacity: 0.8; }
#lab-map .lab-map-label[data-i="${n}"] { fill: var(--lab-question); font-weight: 700; font-size: 13px; }
#lab-panels .lab-panel[data-i="${n}"] { outline: 3px solid var(--lab-question); outline-offset: 2px; background: var(--lab-surface); }
#lab-panels .lab-panel[data-i="${n}"] .lab-panel-text { -webkit-line-clamp: unset; }
#lab-panels .lab-panel[data-i="${n}"]::before { content: "Picked on the map"; align-self: flex-start; padding: 1px 8px; border-radius: 999px; background: var(--lab-question); color: var(--lab-surface); font-size: 11px; font-weight: 600; }`,
  );
  root.classList.toggle("proto-has-pick", n !== null);
  drawPick();
}

/** Goes to stage 4's panel the way main does: the map's own click, let through. */
function openInStep4(i: number) {
  bypass = true;
  dotOf(i)?.querySelector(".lab-map-hit")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  bypass = false;
}

/** D: stage 4's own list scrolls to the panel, if it isn't already in sight. The strip stays where it is. */
function scrollPanel(i: number) {
  const panel = panelOf(i);
  const stage = panel?.closest<HTMLElement>(".lab-step");
  if (!panel || !stage) return;
  const heading = stage.querySelector<HTMLElement>(":scope > h2")?.offsetHeight ?? 0;
  const [p, st] = [panel.getBoundingClientRect(), stage.getBoundingClientRect()];
  if (p.top >= st.top + heading && p.bottom <= st.bottom) return;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  stage.scrollTo({ top: Math.max(0, p.top - st.top + stage.scrollTop - heading - 12), behavior: still ? "instant" : "smooth" });
}

function buildReader(i: number, compact: boolean) {
  const panel = panelOf(i);
  const head = h("header", "proto-reader-head");
  const open = h("button", "lab-btn", "Open in step 4 →");
  open.type = "button";
  open.addEventListener("click", () => openInStep4(i));
  const close = h("button", "lab-btn lab-btn-icon", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Unpin");
  close.title = "Unpin (Esc)";
  close.addEventListener("click", () => setPicked(null));
  head.append(h("strong", "", "Pinned"), open, close);
  reader.replaceChildren(head);
  if (panel) {
    const copy = panel.cloneNode(true) as HTMLElement;
    copy.removeAttribute("data-i");
    copy.classList.remove("lab-lit");
    copy.querySelector(".proto-back")?.remove();
    copy.classList.add("proto-reader-panel");
    reader.append(copy);
  } else reader.append(h("p", "", `Chunk ${i + 1}`));
  reader.className = `proto-reader ${compact ? "proto-popover" : "proto-drawer"}`;
}

function drawPick() {
  const v = PICKS[pick].key;
  const dot = picked === null ? null : dotOf(picked);
  // The pinned dot's pulse, in every variant but Now.
  if (dot && v !== "0") layer.append(s("circle", { class: "proto-pulse", transform: dot.getAttribute("transform") ?? "", r: 12 }));

  // Stage 4's pinned panel gets a way back (B).
  for (const b of root.querySelectorAll(".proto-back")) if (v !== "B" || b.closest(".lab-panel")?.getAttribute("data-i") !== String(picked)) b.remove();
  if (v === "B" && picked !== null) {
    const panel = panelOf(picked);
    if (panel && !panel.querySelector(".proto-back")) {
      const back = h("button", "lab-btn proto-back", "← Back to the map");
      back.type = "button";
      back.addEventListener("click", () => root.querySelector<HTMLAnchorElement>('a.lab-pill[data-stage="3"]')?.click());
      panel.append(back);
    }
  }

  const want = picked !== null && (v === "A" || v === "C") ? `${v}:${picked}` : "";
  if (want !== readerFor) {
    readerFor = want;
    if (want) buildReader(picked!, v === "C");
  }
  reader.hidden = !want || !dot;
  // The map's own hover card would sit under the popover on the pinned dot.
  const cardHead = svg.querySelector(".lab-map-card strong")?.textContent ?? "";
  root.classList.toggle("proto-hide-card", v === "C" && picked !== null && (cardHead === `Chunk ${picked + 1}` || cardHead.startsWith(`Chunk ${picked + 1} `)));
  if (reader.hidden || !dot) return;
  const f = figure.getBoundingClientRect();
  const m = svg.getBoundingClientRect();
  const d = dot.querySelector(".lab-map-hit")!.getBoundingClientRect();
  const [dx, dy] = [d.left + d.width / 2 - f.left, d.top + d.height / 2 - f.top];
  if (v === "A") {
    // The drawer takes the side of the map the dot isn't on.
    const left = dx - (m.left - f.left) > m.width / 2;
    reader.dataset.side = left ? "left" : "right";
    reader.dataset.at = `${Math.round(m.top - f.top)},${Math.round(m.height)}`;
    reader.style.top = `${m.top - f.top + 8}px`;
    reader.style.height = `${m.height - 16}px`;
    reader.style.left = left ? `${m.left - f.left + 8}px` : `${m.right - f.left - reader.offsetWidth - 8}px`;
  } else {
    reader.style.height = "";
    const [w, hh] = [reader.offsetWidth, reader.offsetHeight];
    const x = dx + 18 + w > m.right - f.left ? dx - 18 - w : dx + 18;
    reader.style.left = `${Math.max(m.left - f.left + 4, x)}px`;
    reader.style.top = `${clamp(dy - 20, m.top - f.top + 4, Math.max(m.top - f.top + 4, m.bottom - f.top - hh - 4))}px`;
  }
}

function wirePick() {
  const SLOP = 4;
  let down: { x: number; y: number } | null = null;
  svg.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }), true);
  // Before the map's own click listener: A and C keep the Lab where it is.
  svg.addEventListener(
    "click",
    (e) => {
      const v = PICKS[pick].key;
      if (bypass || v === "0") return;
      const moved = down !== null && Math.hypot(e.clientX - down.x, e.clientY - down.y) > SLOP;
      down = null;
      if (moved) return;
      const el = (e.target as Element).closest?.(".lab-pt[data-i]");
      if (!el) return setPicked(null);
      const i = Number(el.getAttribute("data-i"));
      if (v === "B") return setPicked(i);
      e.stopPropagation();
      setPicked(picked === i ? null : i);
      if (v === "D" && picked !== null) scrollPanel(picked);
    },
    true,
  );
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") setPicked(null);
  });
  // B: a panel that slides under a still pointer doesn't take the light.
  const box = $("lab-panels")!;
  box.addEventListener("pointermove", () => (movedOverPanels = true));
  box.addEventListener(
    "pointerover",
    (e) => {
      if ((PICKS[pick].key === "B" || PICKS[pick].key === "D") && !movedOverPanels) e.stopPropagation();
    },
    true,
  );
  new MutationObserver(() => redraw()).observe(box, { childList: true });
}

// ---- the frame: redraw the prototype's layer whenever the map redraws ----
let queued = false;
function redraw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    // The map's clear() empties the svg; its layers are appended as they're first drawn.
    if (svg.lastElementChild !== layer) svg.append(layer);
    layer.replaceChildren();
    drawLabels();
    drawPick();
  });
}

function switcher() {
  const bar = h("div", "proto-bar");
  const row = (name: string, axis: string) => {
    const r = h("div", "proto-bar-row");
    r.dataset.axis = axis;
    r.innerHTML = `<em>${name}</em><button type="button" data-d="-1" aria-label="Previous">←</button><span></span><button type="button" data-d="1" aria-label="Next">→</button>`;
    bar.append(r);
    return r.querySelector("span")!;
  };
  const labelsText = row("Labels  ← →", "labels");
  const pickText = row("Click  [ ]", "pick");
  // Inside #lab, where the --lab-* colours exist.
  root.append(bar);
  const show = () => {
    labelsText.textContent = `${LABELS[labels].key}: ${LABELS[labels].name}`;
    pickText.textContent = `${PICKS[pick].key}: ${PICKS[pick].name}`;
    document.documentElement.dataset.labels = LABELS[labels].key;
    document.documentElement.dataset.pick = PICKS[pick].key;
    const u = new URL(location.href);
    u.searchParams.set("labels", LABELS[labels].key);
    u.searchParams.set("pick", PICKS[pick].key);
    history.replaceState(null, "", u);
    readerFor = "";
    if (PICKS[pick].key === "0") setPicked(null);
    redraw();
  };
  const step = (axis: string, d: number) => {
    if (axis === "labels") labels = (labels + d + LABELS.length) % LABELS.length;
    else pick = (pick + d + PICKS.length) % PICKS.length;
    show();
  };
  bar.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-d]");
    if (b) step(b.closest<HTMLElement>("[data-axis]")!.dataset.axis!, Number(b.dataset.d));
  });
  addEventListener("keydown", (e) => {
    if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (e.key === "ArrowLeft") step("labels", -1);
    if (e.key === "ArrowRight") step("labels", 1);
    if (e.key === "[") step("pick", -1);
    if (e.key === "]") step("pick", 1);
  });
  show();
}

(async () => {
  svg = await until(() => root.querySelector<SVGSVGElement>("#lab-map"), "the map");
  figure = svg.closest<HTMLElement>("figure")!;
  layer = s("g", { class: "proto-layer" }) as SVGGElement;
  dock = h("span", "proto-dock");
  figure.querySelector(".lab-map-tools")!.append(dock);
  key = h("div", "proto-key");
  $("lab-map-legend")!.before(key);
  reader = h("aside", "proto-reader");
  reader.hidden = true;
  figure.append(reader);
  new MutationObserver((ms) => {
    if (ms.every((m) => (m.target as Element).closest?.(".proto-layer"))) return;
    redraw();
  }).observe(svg, { subtree: true, childList: true, attributes: true, attributeFilter: ["transform", "d", "class"] });
  wirePick();
  switcher();

  const emb = await until(() => $<HTMLSelectElement>("lab-emb-choice"), "the embedder menu");
  emb.value = "all-minilm-l6-v2";
  emb.dispatchEvent(new Event("change", { bubbles: true }));
  (await until(() => !$<HTMLButtonElement>("lab-gen-download")?.disabled && $<HTMLButtonElement>("lab-gen-download"), "generator download")).click();
  (await until(() => !$<HTMLButtonElement>("lab-emb-download")?.disabled && $<HTMLButtonElement>("lab-emb-download"), "embedder download")).click();
  const choice = await until(() => ($<HTMLSelectElement>("lab-sample-choice")?.options.length ?? 0) > 0 && $<HTMLSelectElement>("lab-sample-choice"), "the sample menu");
  choice.value = params.get("sample") ?? [...choice.options].find((o) => o.text === "Grand Theft Auto VI")?.value ?? "0";
  choice.dispatchEvent(new Event("change", { bubbles: true }));
  (await until(() => !$<HTMLButtonElement>("lab-sample-load")?.disabled && $<HTMLButtonElement>("lab-sample-load"), "the sample button")).click();
  await until(() => root.querySelector("#lab-panels [data-i]"), "the chunk panels");
  if (params.get("ask") !== "0") (await until(() => root.querySelector<HTMLButtonElement>("#lab-sample-prompts button"), "an Ask button")).click();
  // Then stay on the map: it's what the prototype is about.
  await until(() => svg.querySelector(".lab-map-q"), "the question on the map");
  root.querySelector<HTMLAnchorElement>('a.lab-pill[data-stage="3"]')?.click();
})();

Object.assign(globalThis, { proto: { setPicked, state: () => ({ labels: LABELS[labels].key, pick: PICKS[pick].key, picked }) } });
