// The map's areas (map.ts): what each contour ring holds, and the words that
// name it. A ring is an area of the map where chunks crowd; its name is the
// words its chunks use that the rest of the text uses less.
//
// The crowded areas carry place names. Hovering the map shows the area under
// the pointer, named from the same ring the place name came from, so the two
// always agree. Pure: points in, areas out, all in the map's zoom-1 pixels.

export type XY = [number, number];
/** A contour level as d3-contour gives it: polygons, each an outer ring and then its holes. */
export type ContourLevel = XY[][][];

/** A ring of the map, and the chunks inside it. */
export type MapArea = {
  /** 0 = the outermost contour level (the sparsest), levels - 1 = the most crowded. */
  level: number;
  levels: number;
  /** The outer ring, in zoom-1 pixels. */
  ring: XY[];
  /** Indexes into the points the areas were worked out from. */
  members: number[];
  /** Up to 3 words, the most telling first. */
  words: string[];
  /** Where its name goes: the middle of its chunks. */
  at: XY;
};

export function insideRing([x, y]: XY, ring: readonly XY[]): boolean {
  let hit = false;
  for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [xa, ya] = ring[a];
    const [xb, yb] = ring[b];
    if (ya > y !== yb > y && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) hit = !hit;
  }
  return hit;
}
const insidePolygon = (p: XY, poly: XY[][]) => insideRing(p, poly[0]) && !poly.slice(1).some((hole) => insideRing(p, hole));

const STOP = new Set(
  (
    "the and for are but not you all any can had her was one our out has have him his how its may new now old see two who did get let put say she too use " +
    "that with this from they will would there their what about which when your said each been were them then than also into more some only other such very " +
    "just over most must should could where while after before because through during these those here between every being both once under again upon shall"
  ).split(" "),
);

/** A text's words, lower case, 3 letters or more, common ones left out. A possessive counts as its word: "city's" is "city". */
export function wordsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().match(/[a-z][a-z']{2,}/g) ?? []) {
    const w = raw.replace(/'s?$/, "");
    if (w.length > 2 && !STOP.has(w)) out.add(w);
  }
  return out;
}

/** What naming works from: each chunk's words, and the words in nearly every file. */
export type WordIndex = { words: Set<string>[]; everywhere: Set<string> };

/**
 * Indexes the chunks' words. A word in 70% or more of the files (with 3 files or more) names no one
 * area: the text's subject ("artemis"), or a line every file has, like a licence ("adapted", "wikipedia").
 */
export function wordIndex(chunks: readonly { text: string; file: string }[]): WordIndex {
  const words = chunks.map((c) => wordsOf(c.text));
  const byFile = new Map<string, Set<string>>();
  chunks.forEach((c, k) => {
    const set = byFile.get(c.file) ?? new Set<string>();
    for (const w of words[k]) set.add(w);
    byFile.set(c.file, set);
  });
  const everywhere = new Set<string>();
  if (byFile.size >= 3) {
    const count = new Map<string, number>();
    for (const set of byFile.values()) for (const w of set) count.set(w, (count.get(w) ?? 0) + 1);
    for (const [w, n] of count) if (n >= byFile.size * 0.7) everywhere.add(w);
  }
  return { words, everywhere };
}

/** The words found in many of `members` and in few of the other chunks, the most telling first. */
export function distinctiveWords(index: WordIndex, members: readonly number[], n = 3): string[] {
  const inSet = new Set(members);
  const dfIn = new Map<string, number>();
  const dfOut = new Map<string, number>();
  index.words.forEach((set, k) => {
    const df = inSet.has(k) ? dfIn : dfOut;
    for (const w of set) df.set(w, (df.get(w) ?? 0) + 1);
  });
  // With 3 chunks or more, a word one chunk uses says little about the rest.
  const need = members.length >= 3 ? 2 : 1;
  const outN = Math.max(1, index.words.length - members.length);
  return [...dfIn]
    .filter(([w, c]) => c >= need && !index.everywhere.has(w))
    .map(([w, c]) => [w, c / members.length - (dfOut.get(w) ?? 0) / outN, c] as const)
    .sort((a, b) => b[1] - a[1] || b[2] - a[2] || (a[0] < b[0] ? -1 : 1))
    .slice(0, n)
    .map(([w]) => w);
}

function areaOf(levels: readonly ContourLevel[], level: number, poly: XY[][], points: readonly XY[], index: WordIndex): MapArea {
  const members = points.flatMap((p, k) => (insidePolygon(p, poly) ? [k] : []));
  const at: XY = members.length
    ? [members.reduce((s, k) => s + points[k][0], 0) / members.length, members.reduce((s, k) => s + points[k][1], 0) / members.length]
    : poly[0][0];
  return { level, levels: levels.length, ring: poly[0], members, words: distinctiveWords(index, members), at };
}

/** The most crowded area under `p`: the polygon of the highest contour level that holds it. */
export function areaAt(levels: readonly ContourLevel[], points: readonly XY[], index: WordIndex, p: XY): MapArea | null {
  for (let k = levels.length - 1; k >= 0; k--) {
    const poly = levels[k].find((pl) => insidePolygon(p, pl));
    if (poly) return areaOf(levels, k, poly, points, index);
  }
  return null;
}

/**
 * Up to `max` named places. A peak is a crowded ring with words of its own, not one that mostly
 * repeats a peak already found. Peaks can nest: a wide ring around one other is that one's wider
 * name, so the outer is kept; a ring around two or more is a region of regions and gets no name.
 * Each place is then named from its home ring, the widest ring that holds it and no other place,
 * and hovering anywhere in that ring shows those same words. Places never overlap.
 */
export function namedAreas(levels: readonly ContourLevel[], points: readonly XY[], index: WordIndex, max = 5): MapArea[] {
  const tooBig = points.length * 0.6;
  let peaks: MapArea[] = [];
  for (let k = levels.length - 1; k >= 1 && peaks.length < max + 4; k--)
    for (const poly of levels[k]) {
      const a = areaOf(levels, k, poly, points, index);
      if (a.members.length < 2 || a.members.length > tooBig || a.words.length === 0) continue;
      if (peaks.some((c) => a.members.filter((i) => c.members.includes(i)).length > a.members.length * 0.5)) continue;
      peaks.push(a);
    }
  for (let changed = true; changed; ) {
    changed = false;
    for (const p of peaks) {
      const inner = peaks.filter((o) => o !== p && insideRing(o.at, p.ring));
      if (!inner.length) continue;
      peaks = peaks.filter((o) => (inner.length === 1 ? o !== inner[0] : o !== p));
      changed = true;
      break;
    }
  }
  peaks = peaks.slice(0, max);
  return peaks.map((peak) => {
    for (let k = 0; k < levels.length; k++) {
      const poly = levels[k].find((pl) => insidePolygon(peak.at, pl));
      if (!poly || peaks.some((o) => o !== peak && insideRing(o.at, poly[0]))) continue;
      const home = areaOf(levels, k, poly, points, index);
      if (home.members.length > tooBig || home.words.length === 0) continue;
      // The name stays on the crowd, not in the middle of a wide ring.
      return { ...home, at: peak.at };
    }
    return peak;
  });
}

/** How crowded an area is, in words: its level among the map's contour levels. */
export function crowding(level: number, levels: number): string {
  const f = levels <= 1 ? 1 : level / (levels - 1);
  return f < 0.25 ? "thin edge" : f < 0.5 ? "gentle rise" : f < 0.8 ? "busy slope" : "peak";
}
