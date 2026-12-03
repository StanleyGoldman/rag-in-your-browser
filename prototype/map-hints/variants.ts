// PROTOTYPE, throw away. Three answers to "the map's axes are hard to read,
// can its contour regions say something on hover, and how should the sample
// prompts stand out with an Ask button?":
//   A Captions: no axis; a region shows a floating card, and so does a dot (in place of its tooltip, with map facts, not the panel's text); prompts are marked inline with a small Ask after each.
//   B Word poles: each edge of the map is labelled with the words its chunks share; a region lights up and names itself in place; prompts become a list of chips.
//   C Named terrain: no axes at all; the crowded areas carry place names; a region fills an info strip under the map listing its chunks; prompts become cards.
//   D The picks so far: C's place names; B's name in place on hover, standing in for the place name under it; A's dot card; B's numbered rows.
// The file legend's hover is the same in all three (main.ts).
import { chunks, density, dots, explained, inside, peaks, places, poles, qPoint, regionAt, ringPath, type Region } from "./read";

export type Part = { text: string; prompt: boolean };
export type Ctx = {
  root: HTMLElement;
  svg: SVGSVGElement;
  figure: HTMLElement;
  /** A <g> of the prototype's own, above the relief (or at the top with `top`), emptied on detach. */
  layer(name: string, top?: boolean): SVGGElement;
  /** Fades every dot not in `members`; null for none. */
  dim(members: number[] | null): void;
  /** Puts `text` in the question, asks, and shows the map in stage 3. */
  ask(text: string): void;
  /** An element after the svg, before the legend, emptied on detach. */
  slot(name: string): HTMLElement;
};
export type Attached = {
  region(r: Region | null, at: { x: number; y: number } | null): void;
  /** The dot under the pointer (chunk index), or null. */
  dot?(i: number | null, at: { x: number; y: number } | null): void;
  mapChanged?(): void;
  prompts(el: HTMLElement, parts: Part[]): void;
};
export type Variant = { key: string; name: string; attach(ctx: Ctx): Attached };

const NS = "http://www.w3.org/2000/svg";
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const s = (tag: string, attrs: Record<string, string | number>, text?: string) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const askButton = (ctx: Ctx, text: string, label: string, cls: string) => {
  const b = h("button", `lab-btn ${cls}`, label);
  b.type = "button";
  b.title = `Ask: ${text}`;
  b.setAttribute("aria-label", `Ask "${text}"`);
  b.addEventListener("click", () => ctx.ask(text));
  return b;
};
const filesLine = (r: Region) => r.files.map(([f, n]) => `${f} ${n}`).join(", ");
const chunkWord = (n: number) => `${n} chunk${n === 1 ? "" : "s"}`;
const regionWhy = (r: Region) => {
  const f = r.levels <= 1 ? 1 : r.level / (r.levels - 1);
  return f >= 0.8 ? "Many chunks say much the same here: the text dwells on this." : f >= 0.5 ? "These chunks sit close in meaning." : "A loose neighbourhood: related, not alike.";
};

/**
 * A: no axis at all; a region gets a floating card; a dot gets a card of its own in place of the
 * browser's tooltip, saying where it sits on the map (the panel in stage 4 keeps its text and score);
 * prompts are marked inline.
 */
const Captions: Variant = {
  key: "A",
  name: "Captions",
  attach(ctx) {
    const card = h("div", "proto-a-card");
    card.hidden = true;
    ctx.figure.append(card);
    const outline = ctx.layer("proto-region");
    const place = (at: { x: number; y: number }) => {
      const box = ctx.figure.getBoundingClientRect();
      card.style.left = `${Math.min(at.x - box.left + 14, box.width - 250)}px`;
      card.style.top = `${at.y - box.top + 14}px`;
      card.hidden = false;
    };
    return {
      mapChanged() {
        // The dots' own tooltips: the card replaces them.
        for (const t of ctx.svg.querySelectorAll(".lab-map-dots title")) t.remove();
      },
      region(r, at) {
        outline.replaceChildren();
        ctx.dim(r?.members ?? null);
        if (!r || !at) {
          card.hidden = true;
          return;
        }
        outline.append(s("path", { d: ringPath(r.ring), class: "proto-region-ring" }));
        card.className = "proto-a-card";
        card.replaceChildren(
          h("strong", "", `${density(r.level, r.levels)} · ${chunkWord(r.members.length)}`),
          h("span", "", r.words.length ? `They share: ${r.words.join(", ")}` : "No words in common."),
          ...(r.files.length > 1 || r.files[0]?.[0] ? [h("span", "proto-muted", filesLine(r))] : []),
          ...(r.hasQ ? [h("span", "proto-q", `Your question lands here; ${r.retrieved} of the 3 retrieved ${r.retrieved === 1 ? "is" : "are"} inside.`)] : []),
          h("span", "proto-muted", regionWhy(r)),
        );
        place(at);
      },
      dot(i, at) {
        if (i === null || !at) {
          card.hidden = true;
          return;
        }
        const all = dots(ctx.svg);
        const me = all.find((d) => d.i === i);
        if (!me) return;
        const info = chunks(ctx.root).get(i);
        const words = (info?.text ?? "").split(/\s+/);
        const near = all
          .filter((d) => d.i !== i)
          .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))
          .slice(0, 3)
          .map((d) => d.i + 1);
        const r = regionAt(ctx.root, ctx.svg, [me.x, me.y]);
        const q = qPoint(ctx.svg);
        const top = ctx.svg.querySelector(`.lab-map-dots > g.lab-pt-top[data-i="${i}"]`) !== null;
        card.className = `proto-a-card proto-a-dot ${me.cls}`;
        const head = h("strong", "");
        head.append(h("span", "proto-a-swatch"), `Chunk ${i + 1}${info?.file ? ` · ${info.file}` : ""}`);
        card.replaceChildren(
          head,
          h("span", "proto-a-gist", `${words.slice(0, 12).join(" ")}${words.length > 12 ? " …" : ""}`),
          h("span", "", r ? `Sits in: ${density(r.level, r.levels).toLowerCase()} of ${chunkWord(r.members.length)}${r.words.length ? ` (${r.words.join(", ")})` : ""}` : "Sits alone, outside every contour."),
          h("span", "", `Nearest on the map: ${near.join(", ")}`),
          ...(q ? [h("span", top ? "proto-q" : "proto-muted", top ? "One of the 3 retrieved: score and text in its panel." : "Not retrieved. Its score is in its panel.")] : []),
        );
        place(at);
      },
      prompts(el, parts) {
        el.replaceChildren(
          ...parts.flatMap((p): (string | HTMLElement)[] => (p.prompt ? [h("mark", "proto-a-prompt", `“${p.text}”`), askButton(ctx, p.text, "Ask ↵", "proto-a-ask")] : [p.text])),
        );
      },
    };
  },
};

/** B's hover: the region outlined, its words and facts written in the middle of it. */
function nameInPlace(ctx: Ctx, glow: SVGGElement, name: SVGGElement, r: Region | null, words = r?.words ?? []) {
  glow.replaceChildren();
  name.replaceChildren();
  ctx.dim(r?.members ?? null);
  if (!r) return;
  glow.append(s("path", { d: ringPath(r.ring), class: "proto-region-ring proto-b-glow" }));
  const t = s("text", { class: "proto-b-place", x: r.cx, y: r.cy - 14, "text-anchor": "middle" });
  t.append(s("tspan", { x: r.cx, dy: 0 }, words.length ? words.join(" · ") : "(no shared words)"));
  t.append(s("tspan", { x: r.cx, dy: 13, class: "proto-b-sub" }, `${chunkWord(r.members.length)} · ${density(r.level, r.levels).toLowerCase()}${r.hasQ ? " · Q is here" : ""}`));
  name.append(t);
}

/** B's prompts: the lead with (1) (2) (3), then a numbered row per question, each with Ask. */
function numberedRows(ctx: Ctx, el: HTMLElement, parts: Part[]) {
  const list = h("ul", "proto-b-chips");
  let n = 0;
  const lead = parts.map((p) => (p.prompt ? `(${++n})` : p.text));
  for (const p of parts.filter((p) => p.prompt)) {
    const li = h("li", "proto-b-chip");
    li.append(h("span", "proto-b-chip-n", String(list.children.length + 1)), h("span", "proto-b-chip-text", p.text), askButton(ctx, p.text, "Ask", "proto-b-ask"));
    list.append(li);
  }
  el.replaceChildren(lead.join(""), list);
}

/** C's place names: the top 2 words of each crowded area, written on it. D names them from their home rings. */
function placeNames(ctx: Ctx, names: SVGGElement, from = peaks): Region[] {
  names.replaceChildren();
  const found = from(ctx.root, ctx.svg);
  for (const r of found) {
    const t = s("text", { class: "proto-c-name", x: r.cx, y: r.cy - 10, "text-anchor": "middle" }, r.words.slice(0, 2).join(" & "));
    t.dataset.at = `${r.cx},${r.cy}`;
    names.append(t);
  }
  return found;
}

/** B: each edge carries the words its chunks share; a region names itself in place; prompts become chips. */
const Poles: Variant = {
  key: "B",
  name: "Word poles",
  attach(ctx) {
    const axes = ctx.layer("proto-b-axes", true);
    const glow = ctx.layer("proto-region");
    const name = ctx.layer("proto-b-name", true);
    const note = ctx.slot("proto-b-note");
    return {
      mapChanged() {
        const p = poles(ctx.root, ctx.svg);
        const [x, y] = explained(ctx.svg);
        const vb = ctx.svg.viewBox.baseVal;
        const W = vb.width;
        const H = vb.height;
        const label = (text: string, attrs: Record<string, string | number>) => axes.append(s("text", { class: "proto-b-pole", ...attrs }, text));
        axes.replaceChildren();
        if (p.left.length) label(`← ${p.left.join(" · ")}`, { x: 8, y: H / 2, "text-anchor": "start" });
        if (p.right.length) label(`${p.right.join(" · ")} →`, { x: W - 8, y: H / 2 + 14, "text-anchor": "end" });
        if (p.top.length) label(`↑ ${p.top.join(" · ")}`, { x: W / 2, y: 16, "text-anchor": "middle" });
        if (p.bottom.length) label(`↓ ${p.bottom.join(" · ")}`, { x: W / 2, y: H - 8, "text-anchor": "middle" });
        note.textContent = `Each edge names the words most common among the chunks on that side. Left↔right keeps ${x} of how the chunks differ, up↕down ${y}.`;
      },
      region: (r) => nameInPlace(ctx, glow, name, r),
      prompts: (el, parts) => numberedRows(ctx, el, parts),
    };
  },
};

/** C: no axes; crowded areas carry place names; a region fills a strip under the map; prompts become cards. */
const Terrain: Variant = {
  key: "C",
  name: "Named terrain",
  attach(ctx) {
    const names = ctx.layer("proto-c-names", true);
    const outline = ctx.layer("proto-region");
    const strip = ctx.slot("proto-c-strip");
    const idle = () => {
      strip.replaceChildren(h("span", "proto-muted", "No axes here: up, down, left and right mean nothing on their own, only closeness does. The named areas are where chunks crowd, named for the words they share. Hover an area to see what's in it."));
    };
    idle();
    return {
      mapChanged: () => void placeNames(ctx, names),
      region(r) {
        outline.replaceChildren();
        ctx.dim(r?.members ?? null);
        if (!r) return idle();
        outline.append(s("path", { d: ringPath(r.ring), class: "proto-region-ring" }));
        const head = h("p", "proto-c-head");
        head.append(h("strong", "", `${density(r.level, r.levels)}: ${chunkWord(r.members.length)}`), ` sharing ${r.words.join(", ") || "no particular words"}. ${regionWhy(r)}${r.hasQ ? ` Your question lands here (${r.retrieved} of the 3 retrieved).` : ""}`);
        const list = h("ol", "proto-c-list");
        const panels = ctx.root.querySelector("#lab-panels")!;
        for (const i of r.members.slice(0, 6)) {
          const text = panels.querySelector(`[data-i="${i}"] .lab-panel-text`)?.textContent ?? "";
          const li = h("li", "");
          li.append(h("span", "proto-c-no", `${i + 1}`), ` ${text.slice(0, 80)}${text.length > 80 ? "…" : ""}`);
          list.append(li);
        }
        if (r.members.length > 6) list.append(h("li", "proto-muted", `and ${r.members.length - 6} more`));
        strip.replaceChildren(head, list);
      },
      prompts(el, parts) {
        el.replaceChildren(
          ...parts.map((p) => {
            if (!p.prompt) return h("span", "", p.text);
            const card = h("span", "proto-c-card");
            card.append(h("span", "proto-c-card-text", p.text), askButton(ctx, p.text, "→", "proto-c-ask"));
            return card;
          }),
        );
      },
    };
  },
};

/** D: the picks so far, put together. */
const Picks: Variant = {
  key: "D",
  name: "The picks",
  attach(ctx) {
    // A gives the dot card (and drops the dots' tooltips); its region card goes unused.
    const a = Captions.attach(ctx);
    const names = ctx.layer("proto-c-names", true);
    const glow = ctx.layer("proto-region");
    const name = ctx.layer("proto-b-name", true);
    let hovered: Region | null = null;
    let named: Region[] = [];
    // The hover's label stands in for the place names inside the hovered ring.
    const giveWay = () => {
      for (const t of names.querySelectorAll<SVGTextElement>("text")) {
        const [x, y] = (t.dataset.at ?? "").split(",").map(Number);
        t.classList.toggle("proto-hidden", hovered !== null && inside([x, y], hovered.ring));
      }
    };
    return {
      mapChanged() {
        a.mapChanged?.();
        named = placeNames(ctx, names, places);
        giveWay();
      },
      region(r, at) {
        // Inside a named place's home ring, the hover is that ring: the same words the name is made of.
        // Home rings never overlap. Elsewhere, the ring under the pointer as usual.
        if (r && at) {
          const p = new DOMPoint(at.x, at.y).matrixTransform(ctx.svg.getScreenCTM()!.inverse());
          r = named.find((n) => inside([p.x, p.y], n.ring)) ?? r;
        }
        hovered = r;
        nameInPlace(ctx, glow, name, r);
        giveWay();
      },
      dot: (i, at) => a.dot!(i, at),
      prompts: (el, parts) => numberedRows(ctx, el, parts),
    };
  },
};

export const VARIANTS: Variant[] = [Captions, Poles, Terrain, Picks];
