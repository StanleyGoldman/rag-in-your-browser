// The Lab's pure logic, with no DOM and no model, so it tests on its own:
// splitting text into chunks, cosine similarity and ranking, the prompt's
// messages, and mapping the model URLs Transformers.js asks for to the files
// of a picked folder.

import type { Message } from "@huggingface/transformers";

/** The system message, word for word. */
export const SYSTEM_PROMPT = "Answer only from the context. If the answer isn't there, say you don't know.";

/** How many chunks go into the prompt. */
export const TOP_K = 3;

/** Paragraphs are separated by one or more blank lines; each is trimmed, and empty ones are dropped. */
export function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** How text is cut into chunks, in words. Milestone 3 puts both on sliders. */
export type ChunkOptions = { size: number; overlap: number };

/**
 * About 160 of MiniLM's word pieces for 120 English words, under the 256 it
 * reads (it truncates the rest) and close to the 128 it was trained on.
 */
export const CHUNK_DEFAULTS: ChunkOptions = { size: 120, overlap: 30 };

/** A chunk: its place in the list, the file it came from, the paragraph of that file (0-based), its text and its length in words. */
export type Chunk = { index: number; source: string; paragraph: number; text: string; words: number };

/** One of the reader's files: its name (a path, for a file from a folder) and its text. */
export type Doc = { name: string; text: string };

/**
 * The text's chunks. A chunk never crosses a blank line: a paragraph of up
 * to `size` words is one chunk, kept as written. A longer one becomes
 * windows of `size` words, each starting `size - overlap` words after the
 * last, and the last ending on the paragraph's last word. `size` is at
 * least 1 and `overlap` from 0 to `size - 1`. Each chunk names `source`.
 */
export function chunkText(text: string, { size, overlap }: ChunkOptions, source = ""): Chunk[] {
  const n = Math.max(1, Math.floor(size));
  const step = n - Math.min(Math.max(0, Math.floor(overlap)), n - 1);
  const chunks: Chunk[] = [];
  splitParagraphs(text).forEach((p, paragraph) => {
    const words = p.split(/\s+/);
    if (words.length <= n) {
      chunks.push({ index: chunks.length, source, paragraph, text: p, words: words.length });
      return;
    }
    for (let start = 0; ; start += step) {
      const window = words.slice(start, start + n);
      chunks.push({ index: chunks.length, source, paragraph, text: window.join(" "), words: window.length });
      if (start + n >= words.length) break;
    }
  });
  return chunks;
}

/** Every file's chunks, one file after another, numbered across them all. A chunk never crosses from one file into the next. */
export function chunkDocs(docs: readonly Doc[], options: ChunkOptions): Chunk[] {
  return docs.flatMap((d) => chunkText(d.text, options, d.name)).map((c, index) => ({ ...c, index }));
}

/** Where a chunk came from, for people: "notes.md ¶2". */
export function chunkPlace(c: Pick<Chunk, "source" | "paragraph">): string {
  return `${c.source ? `${c.source} ` : ""}¶${c.paragraph + 1}`;
}

/** The folder every name sits in, with its trailing slash: "docs/" for docs/a.md and docs/b/c.md; "" when they share none. */
export function commonFolder(names: readonly string[]): string {
  if (names.length === 0) return "";
  let prefix = names[0].slice(0, names[0].lastIndexOf("/") + 1);
  for (const n of names) while (prefix !== "" && !n.startsWith(prefix)) prefix = prefix.slice(0, prefix.slice(0, -1).lastIndexOf("/") + 1);
  return prefix;
}

/** `name`, or the first of name-2, name-3… (before its extension) that isn't in `taken`. */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(name)) return name;
  // The extension is from the last dot of the last path part, unless that part starts with it (".env").
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > name.lastIndexOf("/") + 1 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let k = 2; ; k++) if (!used.has(`${stem}-${k}${ext}`)) return `${stem}-${k}${ext}`;
}

/** Cosine similarity: from -1 to 1, 1 for the same direction; 0 when either vector is all zeros. */
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) throw new Error(`Vectors of different lengths: ${a.length} and ${b.length}`);
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa === 0 || bb === 0 ? 0 : dot / Math.sqrt(aa * bb);
}

export type Ranked = Chunk & { score: number };

/** Every chunk with its cosine to the question, best first; a tie keeps the earlier chunk first. */
export function rank(chunks: Chunk[], vectors: ArrayLike<number>[], question: ArrayLike<number>): Ranked[] {
  if (chunks.length !== vectors.length) throw new Error(`${chunks.length} chunks but ${vectors.length} vectors`);
  return chunks.map((c, i) => ({ ...c, score: cosine(vectors[i], question) })).sort((a, b) => b.score - a.score || a.index - b.index);
}

/** Rows of a [rows, width] tensor's flat data, as views (no copy). */
export function rows(data: Float32Array, width: number): Float32Array[] {
  if (width <= 0 || data.length % width !== 0) throw new Error(`${data.length} values don't split into rows of ${width}`);
  const out: Float32Array[] = [];
  for (let i = 0; i < data.length; i += width) out.push(data.subarray(i, i + width));
  return out;
}

/** A score for people, to three places: "0.612". */
export function formatScore(n: number): string {
  return n.toFixed(3);
}

/** Whether a file the reader chose is one the Lab reads as text: .txt or .md, any case. */
export function isTextFile(name: string): boolean {
  return /\.(txt|md|markdown)$/i.test(name);
}

/** The chat: the system message, then one user message holding the paragraphs and then the question. */
export function buildMessages(paragraphs: string[], question: string): Message[] {
  const context = paragraphs.length > 0 ? paragraphs.join("\n\n") : "(no paragraph matched the question)";
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `Context:\n\n${context}\n\nQuestion: ${question.trim()}` },
  ];
}

/** The model alone: the question as the only message, as it would go to a chatbot. No system message, since ours is about a context. */
export function buildAloneMessages(question: string): Message[] {
  return [{ role: "user", content: question.trim() }];
}

/**
 * Whether the model alone's last answer stands for `question`. Its prompt is
 * the question alone and decoding is greedy (the likeliest token every time),
 * so the same question gives the same answer, whatever the text or sliders.
 */
export function aloneReusable(last: { question: string } | null, question: string): boolean {
  return last !== null && last.question === question.trim();
}

/** What the model alone's run saved against the run with retrieval, for the page. */
export function aloneSaved(r: { retrievalMs: number; ragPromptTokens: number; alonePromptTokens: number; ragFirstMs: number; aloneFirstMs: number }): string {
  const s = (ms: number) => (ms / 1000).toFixed(1);
  const gap = r.ragFirstMs - r.aloneFirstMs;
  return (
    `It skipped retrieval (embedding the question and ranking the chunks, ${r.retrievalMs.toFixed(0)} ms) and read ${r.alonePromptTokens} prompt tokens instead of ${r.ragPromptTokens}, ` +
    `so its first token came ${s(Math.abs(gap))} s ${gap >= 0 ? "sooner" : "later"} (${s(r.aloneFirstMs)} s against ${s(r.ragFirstMs)} s).`
  );
}

/** A picked file: the browser's webkitRelativePath ("qwen3-0.6b/onnx/model.onnx") and the file. */
export type Picked<F> = { path: string; file: F };

/**
 * The picked folder's name and its files keyed by their path inside it, the
 * top folder stripped: "qwen3-0.6b/onnx/model.onnx" becomes "onnx/model.onnx".
 * Returns null when nothing was picked.
 */
export function folderFiles<F>(picked: Picked<F>[]): { folder: string; files: Map<string, F> } | null {
  if (picked.length === 0) return null;
  const folder = picked[0].path.split("/")[0];
  const files = new Map<string, F>();
  for (const { path, file } of picked) {
    const slash = path.indexOf("/");
    files.set(slash < 0 ? path : path.slice(slash + 1), file);
  }
  return { folder, files };
}

/**
 * The path inside the picked folder that a URL Transformers.js asks for
 * names, or null when the URL isn't one of the model's. With
 * `env.allowLocalModels` it asks for `<localModelPath><folder>/<file>`,
 * such as "/models/qwen3-0.6b/onnx/model_q4f16.onnx", as a string rather
 * than a full URL. A folder name that isn't a valid Hugging Face model id
 * (one with a space or "--") gets no prefix: "my model/config.json".
 */
export function modelPath(url: string, localModelPath: string, folder: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(new URL(url, "http://lab.invalid/").pathname);
  } catch {
    return null;
  }
  const prefixes = [`${localModelPath.replace(/\/*$/, "/")}${folder}/`.replace(/^\/*/, "/"), `/${folder}/`];
  for (const prefix of prefixes) {
    if (decoded.startsWith(prefix)) return decoded.slice(prefix.length);
  }
  return null;
}

/** A byte count for people: "569.8 MB". Decimal units, like `hf download` and `ls -h --si`. */
export function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`;
  const units = ["kB", "MB", "GB"];
  let v = n;
  let u = -1;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  return `${v.toFixed(1)} ${units[u]}`;
}

/** Tokens per second over a span in milliseconds, to one decimal; 0 for an empty span. */
export function tokensPerSecond(tokens: number, ms: number): number {
  return ms > 0 ? Math.round((tokens / ms) * 10000) / 10 : 0;
}

/** A model the Lab loads from a folder: the folder `hf download` makes, and the files in it Transformers.js asks for. */
export type ModelSpec = {
  /** What it does, for messages: "the generator". */
  role: string;
  /** The step that picks it: "1a". */
  step: string;
  /** The folder the hf command downloads into. */
  folder: string;
  files: readonly { path: string; what: string; size: number }[];
  /** Where the opt-in download comes from: a Hugging Face repo at a pinned commit, so the files can't change under the Lab. */
  hub: { repo: string; revision: string };
};

/** Qwen3 0.6B, q4f16: writes the answer. Its weights are the last file. */
export const GENERATOR: ModelSpec = {
  role: "the generator",
  step: "1a",
  folder: "qwen3-0.6b",
  files: [
    { path: "config.json", what: "the model's shape", size: 912 },
    { path: "generation_config.json", what: "its default generation settings", size: 219 },
    { path: "tokenizer.json", what: "its vocabulary: how text becomes tokens", size: 9_117_040 },
    { path: "tokenizer_config.json", what: "its chat template", size: 10_369 },
    { path: "onnx/model_q4f16.onnx", what: "the weights, about 570 MB", size: 569_789_750 },
  ],
  hub: { repo: "onnx-community/Qwen3-0.6B-ONNX", revision: "79346d370dfae34801d26993fda9ae2372900fd0" },
};

/** all-MiniLM-L6-v2, fp32: turns text into 384 numbers. Its weights are the last file. */
export const EMBEDDER: ModelSpec = {
  role: "the embedder",
  step: "1b",
  folder: "all-minilm-l6-v2",
  files: [
    { path: "config.json", what: "the model's shape", size: 650 },
    { path: "tokenizer.json", what: "its vocabulary: how text becomes word pieces", size: 711_661 },
    { path: "tokenizer_config.json", what: "how it splits and caps text", size: 366 },
    { path: "onnx/model.onnx", what: "the weights, about 90 MB", size: 90_387_606 },
  ],
  hub: { repo: "Xenova/all-MiniLM-L6-v2", revision: "751bff37182d3f1213fa05d7196b954e230abad9" },
};

export type FileCheck = { path: string; what: string; size: number | null };

const weightsOf = (spec: ModelSpec) => spec.files[spec.files.length - 1].path;

/**
 * Whether a picked folder holds `spec`'s model: each file it needs with its
 * size (null when missing), and, when something is missing, what the reader
 * most likely picked instead. `other` is the Lab's other model, so a folder
 * picked in the wrong step says so.
 */
export function checkFolder(spec: ModelSpec, folder: string, files: Map<string, { size: number }>, other?: ModelSpec): { checks: FileCheck[]; ok: boolean; hint: string | null } {
  const checks = spec.files.map(({ path, what }) => ({ path, what, size: files.get(path)?.size ?? null }));
  const ok = checks.every((c) => c.size !== null);
  if (ok) return { checks, ok, hint: null };
  const paths = [...files.keys()];
  const weights = weightsOf(spec);
  const name = weights.slice(weights.lastIndexOf("/") + 1);
  let hint: string;
  if (other && files.has(weightsOf(other))) {
    hint = `That's the folder for ${other.role} (step ${other.step}). For ${spec.role}, pick "${spec.folder}".`;
  } else if (files.has(name) || (folder === "onnx" && !files.has("config.json"))) {
    hint = `That's the "onnx" folder inside the model folder. Pick the folder above it, the one holding config.json.`;
  } else {
    const nested = paths.find((p) => p.endsWith(`/${weights}`));
    if (nested) {
      const inner = nested.slice(0, -weights.length - 1);
      hint = `The model is in "${folder}/${inner}". Pick that folder instead of "${folder}".`;
    } else if (files.has("config.json")) {
      hint = `This looks like the model folder, but files are missing. Download them with the hf command above (it fetches only what's missing).`;
    } else {
      hint = `"${folder}" doesn't look like the model folder: there's no config.json in it. Pick the folder the hf command downloaded into, "${spec.folder}".`;
    }
  }
  return { checks, ok, hint };
}

/** A 2-D map of high-dimensional vectors: their mean, two axes, how much of the spread each keeps, and each vector's place. */
export type Pca = {
  mean: Float64Array;
  /** Unit vectors, at right angles; all zeros where the data has no spread left. */
  axes: [Float64Array, Float64Array];
  /** The share of the total spread (variance) along each axis, from 0 to 1. */
  explained: [number, number];
  /** Each vector's place along the two axes, in the input's order. */
  points: [number, number][];
};

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/**
 * Principal component analysis to two axes, by power iteration with
 * deflation: centre the vectors, find the direction they spread along most
 * by multiplying a start vector by the data until it settles, take that
 * direction out of the data, and do it again for the second axis. The start
 * is the longest remaining vector, and each axis's largest component is made
 * positive, so the same vectors always give the same map.
 */
export function pca(vectors: ArrayLike<number>[]): Pca {
  const n = vectors.length;
  const d = n > 0 ? vectors[0].length : 0;
  const mean = new Float64Array(d);
  for (const v of vectors) for (let j = 0; j < d; j++) mean[j] += v[j] / n;
  const rest = vectors.map((v) => Float64Array.from({ length: d }, (_, j) => v[j] - mean[j]));
  const total = rest.reduce((s, r) => s + dot(r, r), 0);
  const axes: Float64Array[] = [];
  const explained: number[] = [];
  for (let k = 0; k < 2; k++) {
    let axis = new Float64Array(d);
    const start = rest.reduce((best, r) => (dot(r, r) > dot(best, best) ? r : best), axis);
    const norm0 = Math.sqrt(dot(start, start));
    let spread = 0;
    if (norm0 > 1e-12 * Math.sqrt(total || 1)) {
      axis = start.map((x) => x / norm0);
      for (let it = 0; it < 500; it++) {
        const next = new Float64Array(d);
        for (const r of rest) {
          const p = dot(r, axis);
          for (let j = 0; j < d; j++) next[j] += p * r[j];
        }
        const len = Math.sqrt(dot(next, next));
        if (len === 0) break;
        for (let j = 0; j < d; j++) next[j] /= len;
        const moved = 1 - Math.abs(dot(next, axis));
        axis = next;
        if (moved < 1e-12) break;
      }
      let big = 0;
      for (let j = 0; j < d; j++) if (Math.abs(axis[j]) > Math.abs(axis[big])) big = j;
      if (axis[big] < 0) for (let j = 0; j < d; j++) axis[j] = -axis[j];
      for (const r of rest) {
        const p = dot(r, axis);
        spread += p * p;
        for (let j = 0; j < d; j++) r[j] -= p * axis[j];
      }
    }
    axes.push(axis);
    explained.push(total > 0 ? spread / total : 0);
  }
  const fit = { mean, axes: axes as [Float64Array, Float64Array], explained: explained as [number, number], points: [] as [number, number][] };
  fit.points = vectors.map((v) => project(fit, v));
  return fit;
}

/** Where a vector falls on a fitted map: its offset from the mean, along each axis. A question goes here, onto the chunks' map. */
export function project(fit: Pick<Pca, "mean" | "axes">, v: ArrayLike<number>): [number, number] {
  let x = 0;
  let y = 0;
  for (let j = 0; j < fit.mean.length; j++) {
    const c = v[j] - fit.mean[j];
    x += c * fit.axes[0][j];
    y += c * fit.axes[1][j];
  }
  return [x, y];
}

/**
 * A function from map coordinates to the plot's box (SVG user units, y
 * down). Both axes share one scale, so the map isn't stretched; the points'
 * bounds are centred in the box, inside `pad` on every side.
 */
export function plotScale(points: [number, number][], { width, height, pad }: { width: number; height: number; pad: number }): (p: [number, number]) => [number, number] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1] = points.length ? [Math.min(...xs), Math.max(...xs)] : [0, 0];
  const [y0, y1] = points.length ? [Math.min(...ys), Math.max(...ys)] : [0, 0];
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const sx = x1 > x0 ? (width - 2 * pad) / (x1 - x0) : Infinity;
  const sy = y1 > y0 ? (height - 2 * pad) / (y1 - y0) : Infinity;
  const s = Math.min(sx, sy);
  const k = Number.isFinite(s) ? s : 0;
  return ([x, y]) => [width / 2 + (x - cx) * k, height / 2 - (y - cy) * k];
}

/** The chunk-size slider's range, in words. Above about 190 words MiniLM reads only a chunk's start (256 word pieces). */
export const SIZE_RANGE = { min: 10, max: 200, step: 10 };
/** The overlap slider's step; its range is 0 to half the size. */
export const OVERLAP_STEP = 5;

/** The overlap a size allows, at most half of it, so a chunk always starts at least half a chunk after the last. */
export function clampOverlap(size: number, overlap: number): { overlap: number; max: number; lowered: boolean } {
  const max = Math.floor(size / 2);
  return { overlap: Math.min(overlap, max), max, lowered: overlap > max };
}

export type LabelSpot = { x: number; y: number; anchor: "start" | "end" };

/**
 * How far the map is zoomed and panned: a point the default view puts at
 * (px, py) is drawn at (px * k + x * width, py * k + y * height). `k` runs
 * from 1 (every chunk in sight) to MAP_MAX_ZOOM; the offsets are fractions
 * of the map's size, so a view keeps when the map is drawn at a new width.
 */
export type MapView = { k: number; x: number; y: number };
export const MAP_HOME: MapView = { k: 1, x: 0, y: 0 };
export const MAP_MAX_ZOOM = 16;

/** `view` kept in bounds: zoom from 1 to MAP_MAX_ZOOM, and panned no further than the default view's edges. */
export function clampView({ k, x, y }: MapView): MapView {
  const kk = Math.min(MAP_MAX_ZOOM, Math.max(1, k));
  const fit = (v: number) => Math.min(0, Math.max(1 - kk, v));
  return { k: kk, x: fit(x), y: fit(y) };
}

/** `view` zoomed by `factor`, keeping the spot under (mx, my) in place, as a map zooms around the pointer. */
export function zoomAt(view: MapView, factor: number, [mx, my]: [number, number], { width, height }: { width: number; height: number }): MapView {
  const k = Math.min(MAP_MAX_ZOOM, Math.max(1, view.k * factor));
  const keep = (m: number, off: number, size: number) => (m - ((m - off * size) / view.k) * k) / size;
  return clampView({ k, x: keep(mx, view.x, width), y: keep(my, view.y, height) });
}

/** `view` moved by (dx, dy) in the map's units. */
export function panBy(view: MapView, dx: number, dy: number, { width, height }: { width: number; height: number }): MapView {
  return clampView({ k: view.k, x: view.x + dx / width, y: view.y + dy / height });
}

/**
 * Where to put each dot's label (text baseline and anchor), in order: up and
 * to the right of the dot, else down-right, up-left, down-left, taking the
 * first spot that stays in the box and misses every label placed before it.
 * When none does, up-right. `width` and `height` are the label's size.
 */
export function placeLabels(dots: { x: number; y: number; width: number; height: number }[], box: { width: number; height: number }, { gap }: { gap: number }): LabelSpot[] {
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  return dots.map(({ x, y, width, height }) => {
    const spots = [
      { right: true, up: true },
      { right: true, up: false },
      { right: false, up: true },
      { right: false, up: false },
    ].map(({ right, up }) => {
      const x0 = right ? x + gap : x - gap - width;
      const y0 = up ? y - gap - height : y + gap;
      return { rect: { x0, y0, x1: x0 + width, y1: y0 + height }, spot: { x: right ? x + gap : x - gap, y: y0 + height, anchor: right ? "start" : "end" } as LabelSpot };
    });
    const fits = (r: (typeof placed)[number]) => r.x0 >= 0 && r.y0 >= 0 && r.x1 <= box.width && r.y1 <= box.height && placed.every((p) => r.x1 <= p.x0 || r.x0 >= p.x1 || r.y1 <= p.y0 || r.y0 >= p.y1);
    const chosen = spots.find((s) => fits(s.rect)) ?? spots[0];
    placed.push(chosen.rect);
    return chosen.spot;
  });
}

// ---- the Hugging Face path: an opt-in download into the browser's private storage (OPFS) ----

/** The host the download starts from. Large files redirect to Hugging Face's CDN under *.hf.co. */
export const HUB_HOST = "huggingface.co";

/** A file's URL at the model's pinned commit. */
export function hubUrl(spec: ModelSpec, path: string): string {
  return `https://${HUB_HOST}/${spec.hub.repo}/resolve/${spec.hub.revision}/${path}`;
}

/** The download's size in bytes: every file the model needs, at the pinned commit. */
export function modelSize(spec: ModelSpec): number {
  return spec.files.reduce((sum, f) => sum + f.size, 0);
}

/** The model's folder in the browser's storage: its folder name and short commit. */
export function storeFolder(spec: ModelSpec): string {
  return `${spec.folder}@${spec.hub.revision.slice(0, 7)}`;
}

/** Written last, once every file is in: a folder without it is an unfinished download. */
export const COMPLETE_MARKER = "complete.json";
/** Written before a load and removed after it: left behind, the last load never finished (the tab was killed, often for memory). */
export const LOADING_MARKER = "loading";

/** What the browser's storage holds for a model. `have` counts only bytes a resume keeps. */
export type Stored = { kind: "none" } | { kind: "partial"; have: number; total: number } | { kind: "complete"; total: number; crashed: boolean };

/** Read a model's stored folder, given each file's path inside it and its size. */
export function storedState(spec: ModelSpec, files: Map<string, number>): Stored {
  if (files.size === 0) return { kind: "none" };
  const total = modelSize(spec);
  const whole = spec.files.every((f) => files.get(f.path) === f.size);
  if (whole && files.has(COMPLETE_MARKER)) return { kind: "complete", total, crashed: files.has(LOADING_MARKER) };
  const have = spec.files.reduce((sum, f) => {
    const got = files.get(f.path) ?? 0;
    return sum + (got <= f.size ? got : 0);
  }, 0);
  return { kind: "partial", have, total };
}

/** What a download still has to fetch: each file not yet whole, from the byte where it stopped (0 when it's too big to trust). */
export function resumePlan(spec: ModelSpec, files: Map<string, number>): { path: string; from: number; size: number }[] {
  return spec.files
    .filter((f) => files.get(f.path) !== f.size)
    .map((f) => {
      const got = files.get(f.path) ?? 0;
      return { path: f.path, from: got < f.size ? got : 0, size: f.size };
    });
}

/**
 * What a model's Hugging Face controls offer, given what's stored: the main
 * button's action and label, Remove's label (null: hidden) and a note. The
 * labels are short: each sits in its model's row in stage 1, which names the
 * model, and the panel says the files come from Hugging Face.
 */
export type HubOffer = { action: "download" | "resume" | "load"; label: string; remove: string | null; note: string | null };

export function hubOffer(stored: Stored, spec: ModelSpec = GENERATOR): HubOffer {
  if (stored.kind === "complete") {
    const size = formatBytes(stored.total);
    return {
      action: "load",
      label: `Load · ${size}`,
      remove: "Remove",
      note: stored.crashed ? "The last load from this browser didn't finish: the tab may have run out of memory and been closed. Try again, or remove the model." : null,
    };
  }
  if (stored.kind === "partial") {
    const part = formatPart(stored.have, stored.total);
    return {
      action: "resume",
      label: `Resume · ${part}`,
      remove: "Remove",
      note: `An unfinished download is in this browser: ${part}.`,
    };
  }
  return { action: "download", label: `Download · ${formatBytes(modelSize(spec))}`, remove: null, note: null };
}

/** "312.0 of 578.9 MB": a part of a whole, the unit said once when both share it. */
export function formatPart(part: number, whole: number): string {
  const [p, w] = [formatBytes(part), formatBytes(whole)];
  const unit = (s: string) => s.slice(s.indexOf(" "));
  return unit(p) === unit(w) ? `${p.slice(0, p.indexOf(" "))} of ${w}` : `${p} of ${w}`;
}

/** The storage line in step 1, from navigator.storage.estimate(). */
export function storageSummary(estimate: { usage?: number; quota?: number }): string {
  const { usage, quota } = estimate;
  if (usage === undefined || quota === undefined) return "This browser doesn't say how much the site stores.";
  if (usage === 0) return `This site stores nothing in this browser (it may use up to ${formatBytes(quota)}).`;
  return `This site stores ${formatBytes(usage)} in this browser, of ${formatBytes(quota)} it may use.`;
}

/** A warning before the download on a device with little memory (navigator.deviceMemory, in GB, Chrome only); null when there's none to give. */
export function memoryWarning(deviceMemory: number | undefined): string | null {
  if (deviceMemory === undefined || deviceMemory >= 4) return null;
  return `This device reports ${deviceMemory} GB of memory. The download may finish but the load fail: the generator needs about 1 GB free for the GPU.`;
}

/**
 * Each file is stored as parts of this size, each written once. Appending to
 * one big file would make the browser copy all of it into a swap file every
 * time it reopens it; a finished part is never touched again, and a part cut
 * short by a cancel or a closed tab is thrown away, so a resume starts at a
 * part boundary.
 */
export const PART_SIZE = 32 * 1024 * 1024;

/** The stored name of a file's part: "onnx/model.onnx.part000". */
export function partPath(path: string, index: number): string {
  return `${path}.part${String(index).padStart(3, "0")}`;
}

/**
 * The stored entries (each path inside the model's folder and its size)
 * read as files: each file's size and its parts in order, counting parts
 * from 000 up to the first gap. The markers pass through; other entries are
 * dropped.
 */
export function joinParts(entries: Map<string, number>): { sizes: Map<string, number>; parts: Map<string, string[]> } {
  const sizes = new Map<string, number>();
  const parts = new Map<string, string[]>();
  for (const name of entries.keys()) {
    const m = /^(.*)\.part000$/.exec(name);
    if (!m) continue;
    const path = m[1];
    const names: string[] = [];
    let size = 0;
    for (let i = 0; entries.has(partPath(path, i)); i++) {
      names.push(partPath(path, i));
      size += entries.get(partPath(path, i))!;
    }
    sizes.set(path, size);
    parts.set(path, names);
  }
  for (const marker of [COMPLETE_MARKER, LOADING_MARKER]) if (entries.has(marker)) sizes.set(marker, entries.get(marker)!);
  return { sizes, parts };
}
