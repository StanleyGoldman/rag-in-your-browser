// The chunk panels in stage 4, one per chunk: after a question, the
// retrieved ones large (the top `topK`), then every other chunk by score; before one, every
// chunk in file order. Each panel says its rank and score (with a bar to the
// best score), its file and paragraph, its words, how its place on the map
// compares with its score's, and its text with the question's words marked.
// Hovering a panel calls onHover with its chunk; light() lights a panel from
// outside (a hovered dot on the map); pin() marks one as picked on the map,
// with a badge, until it's unpinned. Nothing here scrolls: lab.ts brings a
// pinned panel into view (showPanel).
import { formatScore, mapAgreement, markWords, ordinal, questionWords } from "./logic";

export type PanelItem = {
  i: number;
  /** The file, without the folder every file shares; "" for text with no file. */
  file: string;
  paragraph: number;
  /** The headings the chunk sits under, "" for none. */
  heading: string;
  words: number;
  text: string;
  /** The file's colour class, when there's more than one file. */
  cls: string;
  score: number | null;
  /** 1 = the best score. */
  rank: number | null;
  /** 1 = nearest the question on the map. */
  mapRank: number | null;
};

/** The score bar's width, in steps of 5% (lab.css sets each step: no inline style). */
export const barStep = (score: number, best: number) => Math.round((Math.max(0, score) / Math.max(best, 1e-6)) * 20) * 5;

export function createPanels(box: HTMLElement, onHover: (i: number | null) => void) {
  const byIndex = new Map<number, HTMLElement>();
  let lit: HTMLElement | null = null;
  function light(i: number | null) {
    lit?.classList.remove("lab-lit");
    lit = i === null ? null : (byIndex.get(i) ?? null);
    lit?.classList.add("lab-lit");
    box.classList.toggle("lab-panels-has-lit", lit !== null);
  }
  let pinned: number | null = null;
  /** After a pin, until the pointer really moves: a panel that scrolls under a still pointer doesn't take the light. */
  let still = false;
  function markPin() {
    for (const p of box.querySelectorAll(".lab-pinned")) p.classList.remove("lab-pinned");
    for (const b of box.querySelectorAll(".lab-panel-pin")) b.remove();
    const p = pinned === null ? null : (byIndex.get(pinned) ?? null);
    box.classList.toggle("lab-panels-has-pin", p !== null);
    if (!p) return;
    p.classList.add("lab-pinned");
    p.prepend(el("span", "lab-panel-pin", "Picked on the map"));
  }
  /** A hovered panel lights itself and tells the map. */
  const hovered = (i: number | null) => {
    if ((lit ? Number(lit.dataset.i) : null) === i) return;
    light(i);
    onHover(i);
  };
  box.addEventListener("pointermove", () => (still = false));
  box.addEventListener("pointerover", (e) => {
    if (still) return;
    const el = (e.target as Element).closest<HTMLElement>("[data-i]");
    hovered(el ? Number(el.dataset.i) : null);
  });
  box.addEventListener("pointerleave", () => hovered(null));

  function panel(it: PanelItem, words: string[], best: number, large: boolean) {
    const p = el("article", `lab-panel${large ? " lab-panel-top" : ""}${it.cls ? ` ${it.cls}` : ""}`);
    p.dataset.i = String(it.i);
    byIndex.set(it.i, p);

    const head = el("header", "lab-panel-head");
    head.append(el("span", "lab-panel-chip", it.rank !== null ? `#${it.rank}` : `chunk ${it.i + 1}`));
    if (it.rank !== null) head.append(el("span", "lab-panel-no", `chunk ${it.i + 1}`));
    if (it.score !== null) head.append(el("span", "lab-panel-score", formatScore(it.score)));
    p.append(head);

    if (it.score !== null) {
      const bar = el("div", "lab-panel-bar");
      const fill = el("div", "lab-panel-fill");
      fill.dataset.w = String(barStep(it.score, best));
      bar.append(fill);
      p.append(bar);
    }

    const meta = el("p", "lab-panel-meta");
    const swatch = el("span", "lab-panel-swatch");
    swatch.setAttribute("aria-hidden", "true");
    meta.append(swatch, `${it.file ? `${it.file} · ` : ""}¶${it.paragraph + 1} · ${it.words} words`);
    p.append(meta);

    if (it.rank !== null && it.mapRank !== null) {
      const m = el("p", "lab-panel-meta");
      const agree = mapAgreement(it.rank, it.mapRank);
      m.append(`Score: ${ordinal(it.rank)}. Map: ${ordinal(it.mapRank)} nearest Q · `, el("span", agree.agrees ? "lab-panel-agree" : "lab-panel-disagree", agree.text));
      p.append(m);
    }

    if (it.heading) p.append(el("p", "lab-panel-heading", it.heading));
    const text = el("p", "lab-panel-text");
    for (const piece of markWords(it.text, words)) {
      if (piece.marked) text.append(el("mark", "", piece.text));
      else text.append(piece.text);
    }
    p.append(text);
    return p;
  }

  return {
    /** Shows `items`: by rank when they have one (after a question), the best `topK` large, else in chunk order. */
    show(items: PanelItem[], question: string | null, topK: number) {
      byIndex.clear();
      lit = null;
      box.replaceChildren();
      box.classList.remove("lab-panels-has-lit");
      if (items.length === 0) return;
      const ranked = items.every((it) => it.rank !== null);
      const sorted = ranked ? [...items].sort((a, b) => a.rank! - b.rank!) : items;
      const words = ranked && question ? questionWords(question) : [];
      const best = sorted[0].score ?? 1;
      const top = ranked ? sorted.slice(0, topK) : [];
      const rest = ranked ? sorted.slice(topK) : sorted;
      if (top.length > 0) {
        const grid = el("div", "lab-panels-top");
        for (const it of top) grid.append(panel(it, words, best, true));
        box.append(grid);
      }
      if (rest.length > 0) {
        box.append(el("h4", "lab-panels-title", ranked ? `Every other chunk, by score (${rest.length})` : `Every chunk, in file order (${rest.length}). Ask a question to rank them.`));
        const grid = el("div", "lab-panels-rest");
        for (const it of rest) grid.append(panel(it, words, best, false));
        box.append(grid);
      }
      // A new question draws the panels again: the pinned chunk keeps its mark.
      markPin();
    },
    clear() {
      byIndex.clear();
      lit = null;
      pinned = null;
      box.replaceChildren();
    },
    /** Lights chunk `i`'s panel (from its dot), or none. */
    light,
    /** Marks chunk `i`'s panel as picked on the map, or none. */
    pin(i: number | null) {
      pinned = i;
      still = i !== null;
      markPin();
    },
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
