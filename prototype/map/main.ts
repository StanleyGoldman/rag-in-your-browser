// PROTOTYPE, throwaway: "What could a Phaser-drawn map (or another RAG
// picture) look like?" Seven variants on one page, switched by
// ?variant=A..G, each shown before and after the question
// (?phase=before|after). E and F run A and B together in one canvas with a
// cosine explainer between them. Real embeddings (data.ts, real-data.json).
// Run it with `make prototype`, then open http://localhost:8001/map/.
import * as Phaser from "phaser";
import { CHUNKS, QUESTION, RANKED, TOP_K, isTop } from "./data";
import { H, type Phase, type SceneData, W, setRenderScale } from "./common";
import { StarMap } from "./variant-a-starmap";
import { Rings } from "./variant-b-rings";
import { Pipeline } from "./variant-c-pipeline";
import { Context } from "./variant-d-context";
import { CosineNote, NOTE_H } from "./cosine-note";
import { Breakdown } from "./variant-g-breakdown";

type Frame = [number, number, number, number];
type Variant = { key: string; name: string; size: [number, number]; scenes: { key: string; cls: typeof Phaser.Scene; frame: Frame; layout?: "side" | "stack" }[] };

const VARIANTS: Variant[] = [
  { key: "A", name: "Star map", size: [W, H], scenes: [{ key: "A", cls: StarMap, frame: [0, 0, W, H] }] },
  { key: "B", name: "Rings: re-centred on the question", size: [W, H], scenes: [{ key: "B", cls: Rings, frame: [0, 0, W, H] }] },
  { key: "C", name: "Pipeline: the whole run as a machine", size: [W, H], scenes: [{ key: "C", cls: Pipeline, frame: [0, 0, W, H] }] },
  { key: "D", name: "What the model reads: context windows", size: [W, H], scenes: [{ key: "D", cls: Context, frame: [0, 0, W, H] }] },
  {
    key: "E",
    name: "A and B side by side",
    size: [2 * W, H + NOTE_H],
    scenes: [
      { key: "A", cls: StarMap, frame: [0, 0, W, H] },
      { key: "B", cls: Rings, frame: [W, 0, W, H] },
      { key: "note", cls: CosineNote, frame: [0, H, 2 * W, NOTE_H], layout: "side" },
    ],
  },
  {
    key: "F",
    name: "A above B",
    size: [W, 2 * H + NOTE_H],
    scenes: [
      { key: "A", cls: StarMap, frame: [0, 0, W, H] },
      { key: "note", cls: CosineNote, frame: [0, H, W, NOTE_H], layout: "stack" },
      { key: "B", cls: Rings, frame: [0, H + NOTE_H, W, H] },
    ],
  },
  { key: "G", name: "Why the map and the score disagree", size: [W, H], scenes: [{ key: "G", cls: Breakdown, frame: [0, 0, W, H] }] },
];

const params = new URLSearchParams(location.search);
let current = Math.max(0, VARIANTS.findIndex((v) => v.key === params.get("variant")));
let phase: Phase = params.get("phase") === "after" ? "after" : "before";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
$("question").textContent = `“${QUESTION}”`;

let game: Phaser.Game | null = null;

function start() {
  game?.destroy(true);
  const v = VARIANTS[current];
  // Device pixels per world unit: the canvas is drawn at the size it shows, never stretched.
  const stage = $("stage");
  // In capture mode the render scale is fixed: ?scale=2 gives a canvas twice the world size.
  const rs = CAPTURE ? Number(params.get("scale") ?? 1) : Math.min(4, (stage.clientWidth * (window.devicePixelRatio || 1)) / v.size[0]);
  setRenderScale(rs);
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: "stage",
    width: Math.round(v.size[0] * rs),
    height: Math.round(v.size[1] * rs),
    backgroundColor: "#F6F4EF",
    antialias: true,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_HORIZONTALLY },
    banner: false,
    // Phaser swallows the mouse wheel over its canvas by default, which stops the page scrolling past a tall view (F).
    input: { mouse: { preventDefaultWheel: false }, touch: { capture: false } },
  });
  // In capture mode only cap.frame() moves the game: its own animation loop sleeps.
  if (CAPTURE) game.events.once(Phaser.Core.Events.READY, () => game!.loop.sleep());
  for (const s of v.scenes) game.scene.add(s.key, s.cls, true, { phase, frame: s.frame, layout: s.layout } satisfies SceneData);
  // Debugging: step it by hand from the console when the tab is in the background.
  (window as unknown as { game: Phaser.Game }).game = game;
  (window as unknown as { shot: (ms: number) => Promise<void> }).shot = shot;
  render();
}


/**
 * Debugging: run the game `ms` forward on a fake clock (tweens read
 * Date.now) and show the frame as a full-window image, for screenshots of a
 * background tab, where the canvas doesn't repaint. Click the image to close it.
 */
async function shot(ms: number) {
  const real = Date.now;
  let fake = real();
  Date.now = () => fake;
  let t = game!.loop.now;
  for (let i = 0; i < ms / 16.6; i++) {
    t += 16.6;
    fake += 16.6;
    game!.step(t, 16.6);
  }
  // The snapshot is taken at the next render, so draw one more frame for it.
  const snap = new Promise<HTMLImageElement>((r) => game!.renderer.snapshot((i) => r(i as HTMLImageElement)));
  game!.step(t + 16.6, 16.6);
  Date.now = real;
  const img = await snap;
  let el = document.getElementById("dbg") as HTMLImageElement | null;
  if (!el) {
    el = document.createElement("img");
    el.id = "dbg";
    el.addEventListener("click", () => el!.remove());
    document.body.append(el);
  }
  el.src = img.src;
}

/**
 * Capture mode (?capture=1, used by prototype/capture.mjs): the game runs on
 * a fake clock that only cap.frame(ms) advances, one exact step per frame,
 * so a GIF made from the frames has no dropped frames and the exact speed.
 * Tweens read Date.now, so the fake clock replaces it for the whole page.
 */
const CAPTURE = params.has("capture");
if (CAPTURE) {
  let fake = Date.now();
  let t = 0;
  Date.now = () => fake;
  (window as unknown as { cap: unknown }).cap = {
    phase: (p: Phase) => setPhase(p),
    /** Moves the game `ms` forward and returns that frame as a PNG data URL. */
    frame: (ms: number) =>
      new Promise<string>((resolve) => {
        game!.renderer.snapshot((img) => resolve((img as HTMLImageElement).src));
        fake += ms;
        t += ms;
        game!.step(t, ms);
      }),
  };
}

function setUrl() {
  history.replaceState(null, "", `?${new URLSearchParams({ variant: VARIANTS[current].key, phase })}`);
}

function go(next: number) {
  current = (next + VARIANTS.length) % VARIANTS.length;
  setUrl();
  start();
}

function setPhase(p: Phase) {
  phase = p;
  setUrl();
  for (const s of game?.scene.getScenes(false) ?? []) s.scene.restart({ ...(s.sys.settings.data as SceneData), phase });
  render();
}

/** The state panel: what phase, and the ranking the picture should be showing. */
function render() {
  const v = VARIANTS[current];
  $("label").textContent = `${v.key} (${v.name})`;
  $("ask").toggleAttribute("disabled", phase === "after");
  $("reset").toggleAttribute("disabled", phase === "before");
  const rows = (phase === "after" ? RANKED : CHUNKS)
    .map((c, i) => `<tr class="${phase === "after" && isTop(c) ? "top" : ""}"><td>${phase === "after" ? i + 1 : c.index + 1}</td><td>${c.label}</td><td>${phase === "after" ? c.score.toFixed(2) : "–"}</td></tr>`)
    .join("");
  $("state").innerHTML = `
    <p><b>variant</b> ${v.key} · <b>phase</b> ${phase}</p>
    <p>${phase === "after" ? `Ranked by cosine score; top ${TOP_K} go to the prompt.` : "Chunks in document order; nothing asked yet."}</p>
    <table><thead><tr><th>#</th><th>chunk</th><th>score</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="note">Real: all-MiniLM-L6-v2 embeddings of the Lab's sample, its chunking, scores and PCA map (embed-sample.ts). The answers are illustrative.</p>`;
}

$("ask").addEventListener("click", () => setPhase("after"));
$("reset").addEventListener("click", () => setPhase("before"));
$("replay").addEventListener("click", () => setPhase(phase));
$("prev").addEventListener("click", () => go(current - 1));
$("next").addEventListener("click", () => go(current + 1));
document.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("input, textarea, [contenteditable]")) return;
  if (e.key === "ArrowLeft") go(current - 1);
  if (e.key === "ArrowRight") go(current + 1);
  if (e.key === " ") {
    e.preventDefault();
    setPhase(phase === "before" ? "after" : "before");
  }
});
// A new width needs a new render scale.
let resizeTimer = 0;
window.addEventListener("resize", () => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(start, 300);
});

// Phaser draws text to canvas: wait for Plex so it doesn't render in the fallback font.
await Promise.all(['13px "IBM Plex Sans"', 'bold 13px "IBM Plex Sans"', 'italic 13px "IBM Plex Sans"', '11px "IBM Plex Mono"'].map((f) => document.fonts.load(f)));
setUrl();
start();
