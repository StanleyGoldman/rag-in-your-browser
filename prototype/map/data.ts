// PROTOTYPE, throwaway. Real data for the map prototype: the Lab's
// lighthouse sample cut into its 13 default chunks and embedded, with its
// hard question, by all-MiniLM-L6-v2 (real-data.json, made by
// embed-sample.ts with the Lab's own chunking, ranking and PCA). Only the
// short labels and the two answers are written by hand: the answers are
// illustrative, not the generator's.
import real from "./real-data.json";

export const QUESTION = real.question;
export const TOP_K = real.topK;
export const DIMS = real.dims;
/** The share of the chunks' spread the two map axes keep together. */
export const KEPT = real.explained[0] + real.explained[1];

const LABELS = [
  "Built 1871, first keeper",
  "Tower and lens",
  "Visiting hours",
  "Museum, 1938 hurricane",
  "Fog bell and horn",
  "Gale of 1898",
  "Thorne retires, Pike",
  "Lobster boats",
  "Flash and range",
  "Automated, museum 1974",
  "Terns nest",
  "Rust and repairs",
  "Lens found, relit 2001",
];

export type Chunk = {
  index: number;
  label: string;
  text: string;
  words: number;
  /** Map position: x in -1..1 maps to ±400 world units, y in -1..1 to ±230, one scale for both (see toX/toY in the variants). */
  x: number;
  y: number;
  /** Cosine similarity to QUESTION. */
  score: number;
  /** Squared distance to the question in all dimensions, and the part the map's two axes show. */
  total: number;
  shown: number;
};

// One scale for both axes, so the map isn't stretched, fitting the chunks and the question.
const pts = [...real.chunks.map((c) => c.point), real.questionPoint];
const [x0, x1] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0]))];
const [y0, y1] = [Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
const cx = (x0 + x1) / 2;
const cy = (y0 + y1) / 2;
const s = Math.min((0.92 * 400) / ((x1 - x0) / 2), (0.88 * 230) / ((y1 - y0) / 2));
const norm = ([x, y]: number[]) => ({ x: ((x - cx) * s) / 400, y: ((y - cy) * s) / 230 });

export const CHUNKS: Chunk[] = real.chunks.map((c, i) => ({
  index: c.index,
  label: LABELS[i] ?? `Chunk ${i + 1}`,
  text: c.text,
  words: c.words,
  ...norm(c.point),
  score: c.score,
  total: c.total,
  shown: c.shown,
}));

/** Where the question lands on the map (its projection onto the same two axes). */
export const QUESTION_POINT = norm(real.questionPoint);

export const RANKED: Chunk[] = [...CHUNKS].sort((a, b) => b.score - a.score);
export const TOP: Chunk[] = RANKED.slice(0, TOP_K);
export const isTop = (c: Chunk) => TOP.includes(c);
/** The order the map suggests: nearest to the question on the two axes first. */
export const BY_MAP: Chunk[] = [...CHUNKS].sort((a, b) => a.shown - b.shown);
export const scoreRank = (c: Chunk) => RANKED.indexOf(c) + 1;
export const mapRank = (c: Chunk) => BY_MAP.indexOf(c) + 1;
/** The chunk the map misleads about most: near on the map, far down by score. */
export const MISLED: Chunk = [...CHUNKS].sort((a, b) => scoreRank(b) - mapRank(b) - (scoreRank(a) - mapRank(a)))[0];

export const ANSWER_WITH = "The storm was the 1938 hurricane, which washed away the boathouse.";
export const ANSWER_WITHOUT = "I don't have information about a storm wrecking a boat shed.";

export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** The Lab's colours (src/lab.css), as numbers for Phaser. */
export const COLOR = {
  paper: 0xf6f4ef,
  surface: 0xffffff,
  ink: 0x111418,
  inkSoft: 0x3a3f45,
  muted: 0x5a5f66,
  rule: 0xdcdcd7,
  accent: 0xc2410c,
  accentDeep: 0x9a3412,
  accentBorder: 0xe7c3aa,
  accentWash: 0xfcebdf,
  question: 0x1d4ed8,
  good: 0x2f7d3b,
};
export const CSS = {
  ink: "#111418",
  inkSoft: "#3A3F45",
  muted: "#5A5F66",
  accent: "#C2410C",
  accentDeep: "#9A3412",
  question: "#1D4ED8",
};
export const FONT = '"IBM Plex Sans", system-ui, sans-serif';
export const MONO = '"IBM Plex Mono", ui-monospace, monospace';
