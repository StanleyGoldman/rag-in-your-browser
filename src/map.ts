// The map in stage 3: every chunk placed by meaning (PCA of its embedding,
// worked out in logic.ts), drawn with D3 as SVG in the "Editorial" look:
// fine graph paper, contour lines where chunks crowd, coloured like a relief
// map, the question as a ◆ with dashed lines to the retrieved chunks (the top `topK`).
//
// The map owns its zoom (d3-zoom: the wheel, a drag, a pinch, and the Lab's
// zoom buttons) and its motion: dots glide to new places when the chunks
// change, a new question flies in and its lines draw out. Under "reduce
// motion" each change is drawn at once. Hovering a dot calls onHover with its
// chunk, and clicking it (not a drag that pans) onPick, as does a click on the
// empty map, with null; light() lights a dot from outside (a hovered panel in
// stage 4) and pin() marks one as picked until it's unpinned. At zoom 1 the view holds the
// outer contour rings with a margin, not just the dots.
//
// The map has no axes: PCA's directions mean nothing a reader can name.
// Instead the crowded areas carry place names, from the words their chunks
// share (areas.ts). Hovering an area outlines it, fades the dots outside it
// and names it in place, standing in for the place name it holds. Hovering a
// dot shows a card beside it: where it sits on the map, its nearest dots, and
// whether it was retrieved (its text and score are in its panel in stage 4).
// lightFile() lights one file's dots, for the key under the map.
// No inline style anywhere (the blog's CSP): colours come from classes in
// lab.css, positions from SVG attributes (the card is HTML in a foreignObject).
import { contourDensity, type ContourMultiPolygon } from "d3-contour";
import { easeCubicInOut, easeCubicOut } from "d3-ease";
import { select } from "d3-selection";
import { timer, type Timer } from "d3-timer";
import "d3-transition";
import { zoom as d3zoom, zoomIdentity, type D3ZoomEvent, type ZoomTransform } from "d3-zoom";
import { areaAt, crowding, insideRing, namedAreas, wordIndex, type ContourLevel, type MapArea, type WordIndex } from "./areas";
import { fitBounds, MAP_MAX_ZOOM, mapHeight, placeLabels, plotScale, reliefStep, RELIEF_STEPS, type MapFit } from "./logic";

/** One chunk on the map. `key` stays the same across a re-chunk while the chunk's text does, so its dot glides. */
export type MapItem = {
  i: number;
  key: string;
  point: [number, number];
  /** The chunk's text, for the words that name the map's areas and the start of it in the dot's card. */
  text: string;
  /** Its file, as the list in stage 2 shows it ("" for one file): words found in nearly every file name nothing. */
  file: string;
  /** Extra classes: the file's colour, when there's more than one file. */
  cls: string;
  /** 1 = the best score, once there's a question. */
  rank: number | null;
};

export type MapScene = {
  items: MapItem[];
  /** The question's place, once there is one. */
  q: [number, number] | null;
  qTitle: string;
  /** Chunks above this many get a number only when retrieved. */
  labelAll: number;
  /** How many of the best-ranked chunks are retrieved: they get the dashed lines. */
  topK: number;
};

export type MapParts = {
  svg: SVGSVGElement;
  zoomIn: HTMLButtonElement;
  zoomOut: HTMLButtonElement;
  zoomReset: HTMLButtonElement;
  zoomLevel: HTMLElement;
};

const GLIDE = 800;
const Q_FLY = 700;
const LINKS_AT = 550;
const LINKS = 650;
const GRID = 32;
const PAD = 34;
/** Room kept between the outer contour rings (or the question, or a dot) and the map's frame, at zoom 1. */
export const RELIEF_MARGIN = 14;
/** A press that moves farther than this many pixels before it lifts is a drag (a pan), not a click. */
const CLICK_SLOP = 4;

type Pt = [number, number];
type Placed = MapItem & { x: number; y: number; a: number };

/** Space kept under the map inside its stage: the map box's padding and the stage's. */
const MAP_BOTTOM_ROOM = 36;
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A d3-contour polygon set as an SVG path. */
const pathOf = (polys: number[][][][]) => polys.map((poly) => poly.map((ring) => `M${ring.map((p) => `${+p[0].toFixed(1)},${+p[1].toFixed(1)}`).join("L")}Z`).join("")).join("");
/**
 * Contour lines of where the dots crowd, from their zoom-1 places on a `width` × `height` map:
 * none for fewer than 4 dots. The smoothing (bandwidth) is in zoom-1 pixels too.
 */
export function reliefContours(points: Pt[], width: number, height: number): ContourMultiPolygon[] {
  if (points.length < 4) return [];
  return contourDensity<Pt>()
    .x((d) => d[0])
    .y((d) => d[1])
    .size([width, height])
    .bandwidth(Math.max(18, Math.min(width, height) / 14))
    .thresholds(RELIEF_STEPS)(points);
}
/** The box around the contour rings and the points, [[x0, y0], [x1, y1]]; null when there's nothing. */
export function reliefBounds(contours: ContourMultiPolygon[], points: Pt[]): [Pt, Pt] | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (p: number[]) => {
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  };
  for (const c of contours) for (const poly of c.coordinates) for (const ring of poly) ring.forEach(add);
  points.forEach(add);
  return x0 <= x1 ? [[x0, y0], [x1, y1]] : null;
}
/** The contours moved by `fit`: the same rings, scaled and shifted, not worked out again. */
const fitContours = (contours: ContourMultiPolygon[], { k, dx, dy }: MapFit): ContourMultiPolygon[] =>
  contours.map((c) => ({ ...c, coordinates: c.coordinates.map((poly) => poly.map((ring) => ring.map((p) => [p[0] * k + dx, p[1] * k + dy]))) }));
const along = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

const NS = "http://www.w3.org/2000/svg";
const XHTML = "http://www.w3.org/1999/xhtml";
/** The dot's card: its width, and the room kept for it when it opens upward. */
const CARD_W = 240;
const CARD_H = 150;
const chunkWord = (n: number) => `${n} chunk${n === 1 ? "" : "s"}`;
const ringPath = (ring: readonly Pt[]) => `M${ring.map((p) => `${+p[0].toFixed(1)},${+p[1].toFixed(1)}`).join("L")}Z`;
function svgEl(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(typeof v === "number" ? +v.toFixed(2) : v));
  if (text !== undefined) e.textContent = text;
  return e;
}
function html(tag: string, cls: string, text?: string): HTMLElement {
  const e = document.createElementNS(XHTML, tag) as HTMLElement;
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function createMap(parts: MapParts, onHover: (i: number | null) => void, onPick: (i: number | null) => void = () => {}) {
  const { svg, zoomIn, zoomOut, zoomReset, zoomLevel } = parts;
  const sel = select(svg);
  let W = 400;
  let H = 280;
  let scene: MapScene | null = null;
  /** Where each dot is drawn now, in PCA units: a new motion starts from here. */
  const shown = new Map<string, Pt>();
  let from = new Map<string, Pt>();
  let qFrom: Pt | null = null;
  let qShown: Pt | null = null;
  let started = 0;
  let qStarted = -1;
  let ticking: Timer | null = null;
  let t: ZoomTransform = zoomIdentity;
  /** Where the buttons zoom from: the view a button's animation is heading to, so two quick clicks zoom twice. */
  let goal: ZoomTransform = zoomIdentity;
  let lit: number | null = null;
  /** The chunk picked with a click, marked until it's unpinned. */
  let pinned: number | null = null;
  /** The contour lines, in zoom-1 (home) coordinates, the fit that pulls them inside the frame, and the places they were computed from. */
  let relief: ContourMultiPolygon[] = [];
  let fit: MapFit = { k: 1, dx: 0, dy: 0 };
  let reliefFrom = "";
  /** The contour lines as areas.ts reads them, the dots' zoom-1 places (in scene.items order) and their words. */
  let levels: ContourLevel[] = [];
  let homesNow: Pt[] = [];
  let qHome: Pt | null = null;
  let words: WordIndex = wordIndex([]);
  /** The named places, once the dots have settled, and the relief they were named from. */
  let named: MapArea[] = [];
  let namedFor = "";
  /** What the pointer is over: an area, or a dot (its card). */
  let area: MapArea | null = null;
  let cardFor: number | null = null;
  /** The file class whose dots are lit from the key, if any. */
  let litFile: string | null = null;
  /** The dots as last drawn, for the card's place. */
  let placedNow: Placed[] = [];

  /** The stage the map sits in: it scrolls on its own, and the map fits in what it shows. */
  const stage = svg.closest<HTMLElement>(".lab-step");
  /** The map's height fits the room between its top and the stage's bottom (mapHeight says how). */
  const measure = () => {
    W = Math.max(280, Math.round(svg.getBoundingClientRect().width || 400));
    if (stage && stage.clientHeight > 0) {
      const top = svg.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop;
      H = mapHeight(W, Math.floor(stage.clientHeight - top - MAP_BOTTOM_ROOM));
    } else H = mapHeight(W, null);
  };
  const box = (): [[number, number], [number, number]] => [
    [0, 0],
    [W, H],
  ];
  const zoom = d3zoom<SVGSVGElement, unknown>()
    .scaleExtent([1, MAP_MAX_ZOOM])
    .extent(box)
    .translateExtent([
      [0, 0],
      [Infinity, Infinity],
    ])
    // About 1.3× a mouse wheel tick, twice d3's default; a trackpad pinch (ctrlKey) a little more.
    .wheelDelta((e: WheelEvent) => -e.deltaY * (e.deltaMode === 1 ? 0.1 : e.deltaMode ? 2 : 0.004) * (e.ctrlKey ? 2.5 : 1))
    .on("zoom", (e: D3ZoomEvent<SVGSVGElement, unknown>) => {
      t = e.transform;
      if (e.sourceEvent) goal = t;
      area = null;
      cardFor = null;
      showZoom();
      frame(performance.now());
    });
  // The map can't be panned past its own edges at any zoom.
  zoom.translateExtent([
    [0, 0],
    [W, H],
  ]);
  sel.call(zoom);
  // A double click zooms in d3 by default; here it's for nothing.
  sel.on("dblclick.zoom", null);
  // d3-zoom lets a wheel tick through when it can't change the zoom (zoomed all the
  // way out and wheeling out, or all the way in and wheeling in), and then the page
  // scrolls under the pointer. Over the map the wheel only ever zooms.
  svg.addEventListener("wheel", (e) => e.preventDefault(), { passive: false });

  function showZoom() {
    zoomOut.disabled = zoomReset.disabled = t.k <= 1.001;
    zoomIn.disabled = t.k >= MAP_MAX_ZOOM - 0.001;
    zoomLevel.textContent = `${t.k < 10 ? (Math.round(t.k * 10) / 10).toString() : Math.round(t.k)}×`;
    svg.classList.toggle("lab-map-zoomed", t.k > 1.001);
  }
  /** Zooms by `factor` around the map's centre, as the buttons do, gliding unless motion is reduced. */
  function zoomBy(factor: number) {
    const k = Math.min(MAP_MAX_ZOOM, Math.max(1, goal.k * factor));
    const [cx, cy] = goal.invert([W / 2, H / 2]);
    const next = zoom.constrain()(zoomIdentity.translate(W / 2 - cx * k, H / 2 - cy * k).scale(k), box(), box());
    zoomTo(next);
  }
  function zoomTo(next: ZoomTransform) {
    goal = next;
    if (reduced()) sel.call(zoom.transform, next);
    else sel.transition().duration(350).call(zoom.transform, next);
  }
  zoomIn.addEventListener("click", () => zoomBy(2));
  zoomOut.addEventListener("click", () => zoomBy(0.5));
  zoomReset.addEventListener("click", () => zoomTo(zoomIdentity));
  showZoom();

  svg.addEventListener("pointerover", (e) => {
    const el = (e.target as Element).closest?.("[data-i]");
    setLit(el ? Number(el.getAttribute("data-i")) : null, true);
  });
  svg.addEventListener("pointerleave", () => {
    setLit(null, true);
    hover(null, null);
  });
  // A click on a dot picks its chunk, and one on the empty map picks none. d3-zoom already swallows the click after a mouse drag;
  // the slop check also covers a touch or pen pan, and a press that moved before it lifted.
  let down: { x: number; y: number } | null = null;
  svg.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
  svg.addEventListener("click", (e) => {
    const moved = down !== null && Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_SLOP;
    down = null;
    const el = (e.target as Element).closest?.(".lab-pt[data-i]");
    if (!moved) onPick(el ? Number(el.getAttribute("data-i")) : null);
  });
  // An area or a dot's card under the pointer; nothing while a drag pans the map.
  svg.addEventListener("pointermove", (e) => {
    if (!scene || e.buttons) return hover(null, null);
    const el = (e.target as Element).closest?.(".lab-pt");
    const dot = el ? Number(el.getAttribute("data-i")) : null;
    const m = svg.getScreenCTM?.();
    if (!m) return hover(null, dot);
    const s = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const p = t.invert([s.x, s.y]) as Pt;
    // The innermost ring under the pointer, so the area narrows as the pointer goes uphill.
    // It stays outlined and named while the pointer crosses its dots, so its name doesn't flicker.
    hover(areaAt(levels, homesNow, words, p), dot);
  });

  // The map is redrawn when it gets wider or narrower, or its stage taller or shorter (a window resized, the intro fold opened or closed).
  const resized = new ResizeObserver(() => {
    const [w, h] = [W, H];
    measure();
    if (W !== w || H !== h) {
      zoom.translateExtent(box());
      frame(performance.now());
    }
  });
  resized.observe(svg);
  if (stage) resized.observe(stage);

  function setLit(i: number | null, fromMap: boolean) {
    if (i === lit) return;
    lit = i;
    markLit();
    if (fromMap) onHover(i);
  }
  function markLit() {
    svg.classList.toggle("lab-map-has-lit", lit !== null);
    for (const el of svg.querySelectorAll(".lab-lit")) el.classList.remove("lab-lit");
    if (lit !== null) for (const el of svg.querySelectorAll(`[data-i="${lit}"]`)) el.classList.add("lab-lit");
    // The pinned dot too: each frame writes the dots' classes afresh.
    svg.classList.toggle("lab-map-has-pin", pinned !== null);
    for (const el of svg.querySelectorAll(".lab-pinned")) el.classList.remove("lab-pinned");
    if (pinned !== null) for (const el of svg.querySelectorAll(`[data-i="${pinned}"]`)) el.classList.add("lab-pinned");
  }

  /** The PCA → screen scale that fits the dots and the question, before the contours are fitted too: both axes at one scale. */
  function base() {
    const pts = scene!.items.map((it) => it.point);
    if (scene!.q) pts.push(scene!.q);
    return plotScale(pts, { width: W, height: H, pad: PAD });
  }

  function hover(next: MapArea | null, dot: number | null) {
    if (next?.ring === area?.ring && dot === cardFor) return;
    area = next;
    cardFor = dot;
    drawHover();
  }

  /** The hover's marks, the file lit from the key, and the place names that give way to the hovered area. */
  function drawHover() {
    if (!scene) return;
    const inArea = new Set(area?.members.map((k) => scene!.items[k].i));
    svg.classList.toggle("lab-map-has-area", area !== null);
    svg.classList.toggle("lab-map-has-file", litFile !== null);
    for (const g of svg.querySelectorAll<SVGGElement>(".lab-pt")) {
      g.classList.toggle("lab-in-area", inArea.has(Number(g.getAttribute("data-i"))));
      g.classList.toggle("lab-file-lit", litFile !== null && g.classList.contains(litFile));
    }
    for (const n of svg.querySelectorAll<SVGTextElement>(".lab-map-name"))
      n.classList.toggle("lab-map-name-hidden", area !== null && insideRing([Number(n.dataset.x), Number(n.dataset.y)], area.ring));

    const outline = svg.querySelector(".lab-map-area");
    outline?.setAttribute("transform", t.k === 1 && t.x === 0 && t.y === 0 ? "" : t.toString());
    outline?.replaceChildren(...(area ? [svgEl("path", { class: "lab-map-area-ring", d: ringPath(area.ring) })] : []));

    const label = svg.querySelector(".lab-map-area-label");
    label?.replaceChildren();
    if (area && label) {
      const [x, y] = [t.applyX(area.at[0]), t.applyY(area.at[1]) - 14];
      const q = qHome;
      const text = svgEl("text", { class: "lab-map-area-name", x, y, "text-anchor": "middle" });
      text.append(
        svgEl("tspan", { x, dy: 0 }, area.words.length ? area.words.join(" · ") : "no words of its own"),
        svgEl("tspan", { x, dy: 15, class: "lab-map-area-sub" }, `${chunkWord(area.members.length)} · ${crowding(area.level, area.levels)}${q && insideRing(q, area.ring) ? " · Q is here" : ""}`),
      );
      label.append(text);
    }
    drawCard();
  }

  /** The hovered dot's card, beside it and kept inside the map. */
  function drawCard() {
    const layer = svg.querySelector(".lab-map-card");
    layer?.replaceChildren();
    const k = cardFor === null ? -1 : scene!.items.findIndex((it) => it.i === cardFor);
    const d = placedNow.find((p) => p.i === cardFor);
    if (!layer || k < 0 || !d) return;
    const it = scene!.items[k];
    const up = d.y + 14 + CARD_H > H;
    const fo = svgEl("foreignObject", { x: d.x + 14 + CARD_W > W ? Math.max(0, d.x - 14 - CARD_W) : d.x + 14, y: up ? Math.max(0, d.y - 14 - CARD_H) : d.y + 14, width: CARD_W, height: CARD_H });
    // The box fills the foreignObject; the card sits at its top, or at its bottom when it opens upward.
    const box = html("div", `lab-map-card-box${up ? " lab-map-card-up" : ""}`);
    const card = html("div", `lab-map-card${it.cls ? ` ${it.cls}` : ""}`);
    const head = html("strong", "");
    if (it.cls) head.append(html("span", "lab-swatch"));
    head.append(`Chunk ${it.i + 1}${it.file ? ` · ${it.file}` : ""}`);
    const said = it.text.split(/\s+/).filter(Boolean);
    const home = homesNow[k];
    const sits = home ? areaAt(levels, homesNow, words, home) : null;
    const near = scene!.items
      .map((o, j) => ({ i: o.i, d: homesNow[j] && home ? Math.hypot(homesNow[j][0] - home[0], homesNow[j][1] - home[1]) : Infinity }))
      .filter((o) => o.i !== it.i)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
      .map((o) => o.i + 1);
    const top = scene!.q !== null && it.rank !== null && it.rank <= scene!.topK;
    card.append(
      head,
      html("span", "lab-map-card-gist", `${said.slice(0, 12).join(" ")}${said.length > 12 ? " …" : ""}`),
      html("span", "", sits ? `In a ${crowding(sits.level, sits.levels)} of ${chunkWord(sits.members.length)}${sits.words.length ? `: ${sits.words.join(", ")}` : ""}.` : "Alone, outside every contour line."),
      html("span", "", `Nearest on the map: ${near.join(", ")}.`),
      ...(scene!.q ? [html("span", top ? "lab-map-card-top" : "lab-map-card-muted", top ? `Retrieved, #${it.rank}: its score and text are in step 4.` : "Not retrieved. Its score is in step 4.")] : []),
    );
    box.append(card);
    fo.append(box);
    layer.append(fo);
  }

  /** Draws one frame; true once every motion has finished. */
  function frame(now: number): boolean {
    if (!scene) return true;
    const still = reduced();
    const g = still ? 1 : Math.min(1, (now - started) / GLIDE);
    const ge = easeCubicInOut(g);
    const dotsFit = base();
    // Contours are worked out on the dots fitted to the frame (`dotsFit`), with a bandwidth set by the
    // frame's size alone. Then dots, question and rings are all scaled by one fit so the outer rings
    // sit RELIEF_MARGIN inside the frame. The fit moves the rings but never feeds their bandwidth or
    // the dots they're worked out from, so fitting can't make them change size in a loop.
    const home = (p: Pt): Pt => {
      const [x, y] = dotsFit(p);
      return [x * fit.k + fit.dx, y * fit.k + fit.dy];
    };
    const screen = (p: Pt): Pt => {
      const [x, y] = home(p);
      return [t.applyX(x), t.applyY(y)];
    };
    const places = scene.items.map((it) => {
      const to = it.point;
      const was = from.get(it.key);
      const p: Pt = was ? [was[0] + (to[0] - was[0]) * ge, was[1] + (to[1] - was[1]) * ge] : to;
      shown.set(it.key, p);
      return { it, p, was };
    });
    // The contours come from the dots' zoom-1 places, so a zoom only scales them (render draws them
    // under the zoom transform); they and the fit are worked out again only when the dots or the
    // question move or the map resizes.
    const pre = places.map(({ p }) => dotsFit(p));
    const qPre = scene.q ? dotsFit(scene.q) : null;
    const key = `${W}x${H}:${[...pre, ...(qPre ? [qPre] : [])].map((h) => `${h[0].toFixed(2)},${h[1].toFixed(2)}`).join(" ")}`;
    if (key !== reliefFrom) {
      reliefFrom = key;
      const rings = reliefContours(pre, W, H);
      const bounds = reliefBounds(rings, qPre ? [...pre, qPre] : pre);
      fit = rings.length && bounds ? fitBounds(bounds, { width: W, height: H, margin: RELIEF_MARGIN }) : { k: 1, dx: 0, dy: 0 };
      relief = fitContours(rings, fit);
      levels = relief.map((c) => c.coordinates as unknown as ContourLevel);
    }
    const items: Placed[] = places.map(({ it, p, was }) => {
      const h = home(p);
      return { ...it, x: t.applyX(h[0]), y: t.applyY(h[1]), a: was ? 1 : easeCubicOut(g) };
    });
    // The areas work in the same fitted zoom-1 places as the contour rings.
    homesNow = places.map(({ p }) => home(p));
    qHome = scene.q ? home(scene.q) : null;
    // Places are named once the dots settle: a gliding map has nothing to name yet.
    if (g < 1) {
      named = [];
      namedFor = "";
    } else if (namedFor !== reliefFrom) {
      named = namedAreas(levels, homesNow, words);
      namedFor = reliefFrom;
    }
    let q: { x: number; y: number; a: number } | null = null;
    let links = 0;
    let qDone = true;
    if (scene.q) {
      const qt = still || qStarted < 0 ? 1 : Math.min(1, (now - qStarted) / Q_FLY);
      const qe = easeCubicOut(qt);
      const [tx, ty] = screen(scene.q);
      // A new question flies in from the top right corner; a moved one glides.
      const [fx, fy] = qFrom ? screen(qFrom) : [W + 30, -30];
      q = { x: fx + (tx - fx) * qe, y: fy + (ty - fy) * qe, a: easeCubicOut(Math.min(1, qt * 1.5)) };
      qShown = scene.q;
      const lt = still || qStarted < 0 ? 1 : Math.max(0, Math.min(1, (now - qStarted - LINKS_AT) / LINKS));
      links = easeCubicInOut(lt);
      qDone = lt >= 1;
    } else qShown = null;
    render(items, q, links);
    markLit();
    return g >= 1 && qDone;
  }

  function render(items: Placed[], q: { x: number; y: number; a: number } | null, links: number) {
    placedNow = items;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const layer = (name: string) => {
      let l = sel.select<SVGGElement>(`g.${name}`);
      if (l.empty()) l = sel.append("g").attr("class", name);
      return l;
    };
    layer("lab-map-bg").selectAll("rect").data([0]).join("rect").attr("class", "lab-map-frame").attr("x", 0.5).attr("y", 0.5).attr("width", W - 1).attr("height", H - 1).attr("rx", 6);
    const grid = layer("lab-map-grid");
    grid
      .selectAll<SVGLineElement, number>("line.lab-map-gv")
      .data(Array.from({ length: Math.ceil(W / GRID) - 1 }, (_, k) => (k + 1) * GRID))
      .join("line")
      .attr("class", "lab-map-gv")
      .attr("x1", (d) => d)
      .attr("x2", (d) => d)
      .attr("y1", 0)
      .attr("y2", H);
    grid
      .selectAll<SVGLineElement, number>("line.lab-map-gh")
      .data(Array.from({ length: Math.ceil(H / GRID) - 1 }, (_, k) => (k + 1) * GRID))
      .join("line")
      .attr("class", "lab-map-gh")
      .attr("y1", (d) => d)
      .attr("y2", (d) => d)
      .attr("x1", 0)
      .attr("x2", W);

    // Where chunks crowd: contour lines of their density, coloured sparse to crowded like a relief map.
    // They are in zoom-1 coordinates, so the layer carries the zoom; lab.css keeps their strokes' width.
    const contours = relief;
    layer("lab-map-relief")
      .attr("transform", t.k === 1 && t.x === 0 && t.y === 0 ? null : t.toString())
      .selectAll("path")
      .data(contours)
      .join("path")
      .attr("class", (_, k) => `lab-relief lab-relief-${reliefStep(k, contours.length)}`)
      .attr("d", (c) => pathOf(c.coordinates));
    // The hovered area's outline sits on the contours, in the same zoom-1 coordinates (drawHover).
    layer("lab-map-area");

    const top = items.filter((d) => d.rank !== null && d.rank <= scene!.topK).sort((a, b) => a.rank! - b.rank!);
    layer("lab-map-links")
      .selectAll<SVGLineElement, Placed>("line")
      .data(q ? top : [], (d) => d.key)
      .join("line")
      .attr("class", "lab-map-link")
      .attr("data-i", (d) => d.i)
      .attr("x1", q?.x ?? 0)
      .attr("y1", q?.y ?? 0)
      .attr("x2", (d) => along(q!, d, links).x)
      .attr("y2", (d) => along(q!, d, links).y);

    // Dots, the retrieved ones last so they sit on the rest. Each carries crosshairs to the frame, shown when lit.
    const isTop = (d: Placed) => q !== null && d.rank !== null && d.rank <= scene!.topK;
    const dots = layer("lab-map-dots")
      .selectAll<SVGGElement, Placed>("g")
      .data([...items].sort((a, b) => Number(isTop(a)) - Number(isTop(b))), (d) => d.key)
      .join((enter) => {
        const g = enter.append("g");
        g.append("line").attr("class", "lab-map-cross lab-map-cross-x");
        g.append("line").attr("class", "lab-map-cross lab-map-cross-y");
        g.append("circle").attr("class", "lab-map-pulse").attr("r", 12);
        g.append("circle").attr("class", "lab-map-ring").attr("r", 9);
        g.append("circle").attr("class", "lab-map-dot");
        g.append("circle").attr("class", "lab-map-hit").attr("r", 9);
        return g;
      })
      .order()
      .attr("class", (d) => `lab-pt${isTop(d) ? " lab-pt-top" : ""}${d.cls ? ` ${d.cls}` : ""}`)
      .attr("data-i", (d) => d.i)
      .attr("transform", (d) => `translate(${+d.x.toFixed(2)},${+d.y.toFixed(2)})`)
      .attr("opacity", (d) => +d.a.toFixed(3));
    dots
      .select(".lab-map-cross-x")
      .attr("x1", (d) => -d.x)
      .attr("x2", (d) => W - d.x)
      .attr("y1", 0)
      .attr("y2", 0);
    dots
      .select(".lab-map-cross-y")
      .attr("y1", (d) => -d.y)
      .attr("y2", (d) => H - d.y)
      .attr("x1", 0)
      .attr("x2", 0);
    dots.select(".lab-map-dot").attr("r", (d) => (isTop(d) ? 5 : 3.4));

    const qs = layer("lab-map-question")
      .selectAll<SVGGElement, NonNullable<typeof q>>("g")
      .data(q ? [q] : [])
      .join((enter) => {
        const g = enter.append("g");
        g.append("title");
        g.append("path").attr("class", "lab-map-q").attr("d", "M0 -9L9 0L0 9L-9 0Z");
        g.append("text").attr("class", "lab-map-qlabel").attr("y", 3.5).attr("text-anchor", "middle").text("Q");
        return g;
      })
      .attr("transform", (d) => `translate(${+d.x.toFixed(2)},${+d.y.toFixed(2)})`)
      .attr("opacity", (d) => +d.a.toFixed(3));
    qs.select("title").text(scene!.qTitle);

    // Numbers beside the dots in sight, placed so none overlaps another: every dot when there are few, else the retrieved ones.
    const inView = (d: Placed) => d.x >= 0 && d.x <= W && d.y >= 0 && d.y <= H;
    const numbered = (items.length <= scene!.labelAll ? [...top, ...items.filter((d) => !isTop(d))] : top).filter(inView);
    const spots = placeLabels(
      numbered.map((d) => {
        const size = isTop(d) ? 12 : 10;
        return { x: d.x, y: d.y, width: String(d.i + 1).length * size * 0.62, height: size };
      }),
      { width: W, height: H },
      { gap: 5 },
    );
    layer("lab-map-nums")
      .selectAll<SVGTextElement, Placed>("text")
      .data(numbered, (d) => d.key)
      .join("text")
      .attr("class", (d) => (isTop(d) ? "lab-map-label lab-map-label-top" : "lab-map-label"))
      .attr("data-i", (d) => d.i)
      .attr("x", (_, k) => +spots[k].x.toFixed(2))
      .attr("y", (_, k) => +spots[k].y.toFixed(2))
      .attr("text-anchor", (_, k) => spots[k].anchor)
      .text((d) => d.i + 1);

    // Place names on the crowded areas in sight: the top 2 words of each.
    const names = named.map((n) => ({ n, x: t.applyX(n.at[0]), y: t.applyY(n.at[1]) - 10 })).filter((d) => d.x >= 0 && d.x <= W && d.y >= 0 && d.y <= H);
    layer("lab-map-names")
      .selectAll<SVGTextElement, (typeof names)[number]>("text")
      .data(names)
      .join("text")
      .attr("class", "lab-map-name")
      .attr("data-x", (d) => d.n.at[0])
      .attr("data-y", (d) => d.n.at[1])
      .attr("x", (d) => +d.x.toFixed(2))
      .attr("y", (d) => +d.y.toFixed(2))
      .attr("text-anchor", "middle")
      .text((d) => d.n.words.slice(0, 2).join(" & "));
    layer("lab-map-area-label");
    layer("lab-map-card");
    drawHover();
  }

  function run() {
    ticking?.stop();
    if (frame(performance.now())) return;
    ticking = timer(() => {
      if (frame(performance.now())) ticking?.stop();
    });
  }

  return {
    /** Draws `next`. New chunks (`fresh`) start from the whole map; a new question or the same chunks keep the view. */
    draw(next: MapScene, fresh: boolean) {
      measure();
      zoom.translateExtent(box());
      const qChanged = next.q !== null && (qShown === null || Math.hypot(next.q[0] - qShown[0], next.q[1] - qShown[1]) > 1e-9);
      scene = next;
      from = new Map(shown);
      const keep = new Set(next.items.map((it) => it.key));
      for (const k of [...shown.keys()]) if (!keep.has(k)) shown.delete(k);
      qFrom = qShown;
      const now = performance.now();
      started = now;
      if (next.q === null) qStarted = -1;
      else if (qChanged) qStarted = now;
      words = wordIndex(next.items.map((it) => ({ text: it.text, file: it.file })));
      namedFor = "";
      area = null;
      cardFor = null;
      if (fresh) {
        goal = zoomIdentity;
        sel.interrupt().call(zoom.transform, zoomIdentity);
      }
      run();
    },
    clear() {
      ticking?.stop();
      scene = null;
      shown.clear();
      qShown = null;
      relief = [];
      fit = { k: 1, dx: 0, dy: 0 };
      reliefFrom = "";
      levels = [];
      homesNow = [];
      qHome = null;
      named = [];
      namedFor = "";
      area = null;
      cardFor = null;
      placedNow = [];
      lit = null;
      pinned = null;
      svg.replaceChildren();
    },
    /** Lights chunk `i`'s dot (from its panel), or none. */
    light(i: number | null) {
      setLit(i, false);
    },
    /** Pins chunk `i`'s dot (picked with a click) until another is pinned, or none. */
    pin(i: number | null) {
      pinned = i;
      markLit();
    },
    /** Lights the dots of one file (its colour class, from the key under the map), or none. */
    lightFile(cls: string | null) {
      litFile = cls;
      drawHover();
    },
  };
}
