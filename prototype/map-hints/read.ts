// PROTOTYPE, throw away. Reads what the real map (src/map.ts) and panels
// (src/panels.ts) drew, from the DOM, so the variants need no change to the
// Lab: the dots' places, the contour rings, each chunk's text and file, and
// which words set a group of chunks apart.

export type Pt = [number, number];
export type Dot = { i: number; x: number; y: number; cls: string };
export type Region = {
  /** 0 = the outermost contour (sparse), levels - 1 = the innermost (most crowded). */
  level: number;
  levels: number;
  ring: Pt[];
  members: number[];
  words: string[];
  files: [string, number][];
  hasQ: boolean;
  retrieved: number;
  cx: number;
  cy: number;
};

const STOP = new Set(
  "the and for are but not you all any can had her was one our out has have him his how its may new now old see two who did get let put say she too use that with this from they will would there their what about which when your said each been were them then than also into more some only other such very just over most must should could where while after before because through during these those here between every being both once under again upon shall its it's isn't don't".split(
    " ",
  ),
);

export const svgOf = (root: HTMLElement) => root.querySelector<SVGSVGElement>("#lab-map")!;

const xy = (el: Element | null): Pt | null => {
  const m = el?.getAttribute("transform")?.match(/translate\(([-\d.e]+),([-\d.e]+)\)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
};

export function dots(svg: SVGSVGElement): Dot[] {
  return [...svg.querySelectorAll<SVGGElement>(".lab-map-dots > g[data-i]")].map((g) => {
    const [x, y] = xy(g)!;
    return { i: Number(g.dataset.i), x, y, cls: g.getAttribute("class")?.match(/lab-file-\d+/)?.[0] ?? "" };
  });
}

export const qPoint = (svg: SVGSVGElement) => xy(svg.querySelector(".lab-map-question > g"));

/** Each contour level's rings, parsed from the relief paths (map.ts writes them as M x,y L x,y … Z). */
/** The contour rings, in the svg's own (on-screen) coordinates. The map draws them at zoom 1 under its zoom transform. */
export function levels(svg: SVGSVGElement): Pt[][][] {
  const g = svg.querySelector<SVGGElement>(".lab-map-relief");
  const m = g?.transform.baseVal.consolidate()?.matrix;
  const at = m ? ([x, y]: Pt): Pt => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f] : (p: Pt) => p;
  return [...svg.querySelectorAll<SVGPathElement>(".lab-map-relief path")].map((p) =>
    (p.getAttribute("d") ?? "")
      .split("M")
      .filter(Boolean)
      .map((s) =>
        s
          .replace(/Z/g, "")
          .split("L")
          .map((q) => at(q.split(",").map(Number) as Pt)),
      ),
  );
}

export function inside([x, y]: Pt, ring: Pt[]): boolean {
  let hit = false;
  for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [xa, ya] = ring[a];
    const [xb, yb] = ring[b];
    if (ya > y !== yb > y && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) hit = !hit;
  }
  return hit;
}

const area = (ring: Pt[]) => Math.abs(ring.reduce((s, [x, y], k) => s + x * ring[(k + 1) % ring.length][1] - ring[(k + 1) % ring.length][0] * y, 0)) / 2;

/** Each chunk's text and file, from stage 4's panels. */
export function chunks(root: HTMLElement): Map<number, { text: string; file: string }> {
  const out = new Map<number, { text: string; file: string }>();
  for (const p of root.querySelectorAll<HTMLElement>("#lab-panels .lab-panel[data-i]")) {
    const meta = p.querySelector(".lab-panel-meta")?.textContent ?? "";
    out.set(Number(p.dataset.i), { text: p.querySelector(".lab-panel-text")?.textContent ?? "", file: meta.includes(" · ¶") ? meta.split(" · ¶")[0] : "" });
  }
  return out;
}

// Possessives count as the word: "series'" and "city's" as "series" and "city".
const tokens = (s: string) => new Set((s.toLowerCase().match(/[a-z][a-z']{2,}/g) ?? []).map((w) => w.replace(/'s?$/, "")).filter((w) => w.length > 2 && !STOP.has(w)));

/**
 * Words in nearly every file say nothing about one part of the map: a gist's topic ("artemis") or
 * the licence line each Wikipedia file ends with ("adapted", "wikipedia"). With 3 or more files, a
 * word in 70% of them or more is left out.
 */
function everywhere(texts: Map<number, { text: string; file?: string }>): Set<string> {
  const byFile = new Map<string, Set<string>>();
  for (const { text, file } of texts.values()) {
    const words = byFile.get(file ?? "") ?? new Set<string>();
    for (const w of tokens(text)) words.add(w);
    byFile.set(file ?? "", words);
  }
  const out = new Set<string>();
  if (byFile.size < 3) return out;
  const count = new Map<string, number>();
  for (const words of byFile.values()) for (const w of words) count.set(w, (count.get(w) ?? 0) + 1);
  for (const [w, c] of count) if (c >= byFile.size * 0.7) out.add(w);
  return out;
}

/** The words found in many of `members` and few of the other chunks. */
export function distinctive(texts: Map<number, { text: string; file?: string }>, members: number[], n = 3): string[] {
  const all = [...texts.keys()];
  const skip = everywhere(texts);
  const inSet = new Set(members);
  const dfIn = new Map<string, number>();
  const dfOut = new Map<string, number>();
  for (const i of all) for (const w of tokens(texts.get(i)!.text)) (inSet.has(i) ? dfIn : dfOut).set(w, ((inSet.has(i) ? dfIn : dfOut).get(w) ?? 0) + 1);
  const need = members.length >= 3 ? 2 : 1;
  const outN = Math.max(1, all.length - members.length);
  return [...dfIn]
    .filter(([w, c]) => c >= need && !skip.has(w))
    .map(([w, c]) => [w, c / members.length - (dfOut.get(w) ?? 0) / outN, c] as const)
    .sort((a, b) => b[1] - a[1] || b[2] - a[2])
    .slice(0, n)
    .map(([w]) => w);
}

function describe(root: HTMLElement, svg: SVGSVGElement, level: number, count: number, ring: Pt[], all: Dot[]): Region {
  const inRing = all.filter((d) => inside([d.x, d.y], ring));
  const texts = chunks(root);
  const members = inRing.map((d) => d.i);
  const files = new Map<string, number>();
  for (const i of members) {
    const f = texts.get(i)?.file ?? "";
    if (f) files.set(f, (files.get(f) ?? 0) + 1);
  }
  const q = qPoint(svg);
  const cx = inRing.length ? inRing.reduce((s, d) => s + d.x, 0) / inRing.length : ring[0][0];
  const cy = inRing.length ? inRing.reduce((s, d) => s + d.y, 0) / inRing.length : ring[0][1];
  return {
    level,
    levels: count,
    ring,
    members,
    words: texts.size ? distinctive(texts, members) : [],
    files: [...files].sort((a, b) => b[1] - a[1]),
    hasQ: q !== null && inside(q, ring),
    retrieved: inRing.filter((d) => svg.querySelector(`.lab-map-dots > g.lab-pt-top[data-i="${d.i}"]`)).length,
    cx,
    cy,
  };
}

/** The innermost contour under `p`: its ring, and the chunks inside it. */
export function regionAt(root: HTMLElement, svg: SVGSVGElement, p: Pt): Region | null {
  const ls = levels(svg);
  for (let k = ls.length - 1; k >= 0; k--) {
    const hits = ls[k].filter((r) => inside(p, r));
    // An odd count: inside the level's fill (an even count is a hole in it).
    if (hits.length % 2 === 1) {
      const ring = hits.sort((a, b) => area(a) - area(b))[hits.length - 1];
      return describe(root, svg, k, ls.length, ring, dots(svg));
    }
  }
  return null;
}

/** Up to `max` named areas: the most crowded rings first, skipping ones that mostly repeat a chosen one's chunks. */
export function peaks(root: HTMLElement, svg: SVGSVGElement, max = 5): Region[] {
  const ls = levels(svg);
  const all = dots(svg);
  const chosen: Region[] = [];
  for (let k = ls.length - 1; k >= 1 && chosen.length < max; k--)
    for (const ring of ls[k]) {
      if (chosen.length >= max) break;
      const r = describe(root, svg, k, ls.length, ring, all);
      if (r.members.length < 2 || r.members.length > all.length * 0.6 || r.words.length === 0) continue;
      if (chosen.some((c) => r.members.filter((i) => c.members.includes(i)).length > r.members.length * 0.5)) continue;
      chosen.push(r);
    }
  return chosen;
}

/**
 * The named places: each peak, named from its home ring, the widest ring that holds it and no
 * other peak. Hovering anywhere in that ring shows the same words the name is made of.
 */
export function places(root: HTMLElement, svg: SVGSVGElement, max = 5): Region[] {
  const ls = levels(svg);
  const all = dots(svg);
  const at = (r: Region): Pt => [r.cx, r.cy];
  // Peaks can nest: a wide ring around others. Around one other, it's that one's wider name: keep
  // the outer. Around two or more, it's a region of regions: it gets no name. Until none nest.
  let tops = peaks(root, svg, max + 4);
  for (let changed = true; changed; ) {
    changed = false;
    for (const t of tops) {
      const inner = tops.filter((o) => o !== t && inside(at(o), t.ring));
      if (!inner.length) continue;
      tops = tops.filter((o) => (inner.length === 1 ? o !== inner[0] : o !== t));
      changed = true;
      break;
    }
  }
  tops = tops.slice(0, max);
  return tops.map((top) => {
    for (let k = 0; k < ls.length; k++) {
      // A level's rings that hold this peak; holes don't count, so take the largest.
      const ring = ls[k].filter((r) => inside(at(top), r)).sort((a, b) => area(b) - area(a))[0];
      if (!ring || tops.some((o) => o !== top && inside(at(o), ring))) continue;
      const home = describe(root, svg, k, ls.length, ring, all);
      if (home.members.length > all.length * 0.6 || home.words.length === 0) continue;
      // Keep the peak's place on the map, so the name sits on the crowd, not a wide ring's middle.
      return { ...home, cx: top.cx, cy: top.cy };
    }
    return top;
  });
}

/** The words that set each side of the map apart: its left, right, top and bottom quarters of the chunks. */
export function poles(root: HTMLElement, svg: SVGSVGElement) {
  const texts = chunks(root);
  const all = dots(svg);
  const q = Math.max(2, Math.round(all.length / 4));
  const by = (key: "x" | "y", end: 1 | -1) =>
    distinctive(
      texts,
      [...all].sort((a, b) => (a[key] - b[key]) * end).slice(0, q).map((d) => d.i),
      3,
    );
  return { left: by("x", 1), right: by("x", -1), top: by("y", 1), bottom: by("y", -1) };
}

/** The share each axis keeps, read from the map's own axis labels. */
export function explained(svg: SVGSVGElement): [string, string] {
  const t = [...svg.querySelectorAll(".lab-map-axis")].map((e) => e.textContent?.match(/\d+%/)?.[0] ?? "?");
  return [t[0] ?? "?", t[1] ?? "?"];
}

export function toSvg(svg: SVGSVGElement, e: PointerEvent): Pt {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return [p.x, p.y];
}

export const ringPath = (ring: Pt[]) => `M${ring.map(([x, y]) => `${x},${y}`).join("L")}Z`;

export function density(level: number, levels: number): string {
  const f = levels <= 1 ? 1 : level / (levels - 1);
  return f < 0.25 ? "Thin edge" : f < 0.5 ? "Gentle rise" : f < 0.8 ? "Busy slope" : "Peak";
}
