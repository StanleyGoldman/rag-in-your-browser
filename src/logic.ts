// The Lab's pure logic, with no DOM and no model, so it tests on its own
// (logic.test.ts). In the file's order: splitting text into chunks, cosine
// similarity and ranking, reading a gist link and the API's answer, the
// sample gists' pins, the prompts' messages, mapping the model URLs
// Transformers.js asks for to the files of a picked folder, the model list
// and what a picked folder holds, PCA and the map's helpers (its scale,
// height, ranks, contour colours and labels), the chunking sliders' limits,
// the question's words, and the download's storage layout with what its
// buttons offer. docs/architecture.md says which stage uses each.

import type { Message } from "@huggingface/transformers";

/** The system message, word for word. */
export const SYSTEM_PROMPT = "Answer only from the context. If the answer isn't there, say you don't know.";

/** How many chunks go into the prompt, until the reader moves stage 4's slider. */
export const TOP_K = 3;
/** Stage 4's slider: how many of the ranked chunks the prompt can hold. */
export const TOP_K_RANGE = { min: 1, max: 8 };

/** Paragraphs are separated by one or more blank lines; each is trimmed, and empty ones are dropped. */
export function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/**
 * Where the text is cut before the size applies. `paragraph`: at blank lines
 * only, a heading being one more paragraph. `heading`: at Markdown headings
 * too, each chunk carrying the headings it sits under (splitSections).
 */
export type ChunkBy = "paragraph" | "heading";

/** How text is cut into chunks: the size and overlap in words, and where it's cut first. Stage 3's sliders and its "Cut at" choice set them. */
export type ChunkOptions = { size: number; overlap: number; by?: ChunkBy };

/**
 * About 160 of MiniLM's tokens for 120 English words, under the 256 it
 * reads (it truncates the rest) and close to the 128 it was trained on.
 */
export const CHUNK_DEFAULTS: Required<ChunkOptions> = { size: 120, overlap: 30, by: "paragraph" };

/**
 * A chunk: its place in the list, the file it came from, the paragraph of
 * that file (0-based, headings not counted), the headings it sits under
 * ("" when cut by paragraph, or above the first heading), its text and its
 * length in words. The headings aren't in `text` or `words`: chunkInput
 * puts them in front of the text for the embedder and the prompt.
 */
export type Chunk = { index: number; source: string; paragraph: number; heading: string; text: string; words: number };

/** One of the reader's files: its name (a path, for a file from a folder) and its text. */
export type Doc = { name: string; text: string };

/** A Markdown ATX heading line: 1 to 6 #s, a space or tab, its text, and optional closing #s. */
const HEADING_LINE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
/** The line that opens a fenced code block: 3 or more backticks or tildes. */
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;
/** Between the headings of a path: "Wordle › Reception". */
export const HEADING_JOIN = " › ";

/**
 * The text's paragraphs, each with the Markdown headings it sits under,
 * outermost first and joined by HEADING_JOIN. A heading line ends the
 * paragraph before it and isn't one itself; a deeper heading adds to the
 * path, and one at the same level or above replaces from its level down. A
 * fenced code block is one paragraph, blank lines and all, and a # inside it
 * is not a heading. Paragraphs are trimmed and empty ones dropped.
 */
export function splitSections(text: string): { heading: string; text: string }[] {
  const out: { heading: string; text: string }[] = [];
  const path: string[] = [];
  let lines: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    const p = lines.join("\n").trim();
    lines = [];
    if (p !== "") out.push({ heading: path.filter((h) => h !== "").join(HEADING_JOIN), text: p });
  };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (fence !== null) {
      lines.push(line);
      const close = FENCE_LINE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length && line.trim() === close[1]) fence = null;
      continue;
    }
    const open = FENCE_LINE.exec(line);
    if (open) {
      fence = open[1];
      lines.push(line);
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    const h = HEADING_LINE.exec(line);
    if (h) {
      flush();
      const level = h[1].length;
      path.length = level;
      path[level - 1] = (h[2] ?? "").trim();
      for (let k = 0; k < level - 1; k++) path[k] ??= "";
      continue;
    }
    lines.push(line);
  }
  flush();
  return out;
}

/** The text the embedder reads and the prompt holds for a chunk: its headings, if any, on a line before its text. */
export function chunkInput(c: Pick<Chunk, "heading" | "text">): string {
  return c.heading ? `${c.heading}\n${c.text}` : c.text;
}

/**
 * The text's chunks. A chunk never crosses a blank line, nor, cut by
 * heading, a heading: a paragraph of up to `size` words is one chunk, kept
 * as written. A longer one becomes windows of `size` words, each starting
 * `size - overlap` words after the last, and the last ending on the
 * paragraph's last word. `size` is at least 1 and `overlap` from 0 to
 * `size - 1`. Each chunk names `source`.
 */
export function chunkText(text: string, { size, overlap, by = "paragraph" }: ChunkOptions, source = ""): Chunk[] {
  const n = Math.max(1, Math.floor(size));
  const step = n - Math.min(Math.max(0, Math.floor(overlap)), n - 1);
  const chunks: Chunk[] = [];
  const pieces = by === "heading" ? splitSections(text) : splitParagraphs(text).map((p) => ({ heading: "", text: p }));
  pieces.forEach(({ heading, text: p }, paragraph) => {
    const words = p.split(/\s+/);
    if (words.length <= n) {
      chunks.push({ index: chunks.length, source, paragraph, heading, text: p, words: words.length });
      return;
    }
    for (let start = 0; ; start += step) {
      const window = words.slice(start, start + n);
      chunks.push({ index: chunks.length, source, paragraph, heading, text: window.join(" "), words: window.length });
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

/**
 * A GitHub gist's id from what the reader typed: the id itself, the gist's
 * page (gist.github.com/<owner>/<id>, with or without the owner, a #file
 * anchor or a revision) or one of its raw file links
 * (gist.githubusercontent.com/<owner>/<id>/raw/...). Null for anything else.
 */
export function gistId(input: string): string | null {
  const s = input.trim();
  // Gist ids are hex (the oldest ones are decimal, which is hex too).
  const id = /^[0-9a-f]{5,}$/i;
  if (id.test(s)) return s.toLowerCase();
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  let candidates: string[];
  if (url.hostname === "gist.github.com") candidates = parts.slice(0, 2);
  else if (url.hostname === "gist.githubusercontent.com") candidates = parts.slice(1, 2);
  else if (url.hostname === "api.github.com" && parts[0] === "gists") candidates = parts.slice(1, 2);
  else return null;
  const found = candidates.find((p) => id.test(p.replace(/\.git$/, "")));
  return found ? found.replace(/\.git$/, "").toLowerCase() : null;
}

/** Where the GitHub API describes a gist, its files' text among it: its latest revision, or the one given. */
export function gistApiUrl(id: string, revision?: string): string {
  return `https://api.github.com/gists/${encodeURIComponent(id)}` + (revision ? `/${encodeURIComponent(revision)}` : "");
}

/** A sample the Lab offers: a gist, pinned to a revision so an edit to it doesn't change the Lab until the pin moves. */
export type SampleGist = { id: string; revision: string; title: string };

/**
 * The samples in stage 2's menu, in its order; the first is selected by
 * default. Each is a public gist under
 * StanleyGoldman: 6 or 7 flat .md files, each a section of a Wikipedia
 * article on a subject the default generator doesn't know (mostly from 2025
 * and 2026), summarized, plus a CREDITS.yml with the CC BY-SA 4.0 credit,
 * which the Lab doesn't read (isTextFile). Its description
 * gives the sample questions (gistQuestions). To bump a pin, take the newest
 * revision from https://api.github.com/gists/<id> ("history"[0].version).
 */
export const SAMPLE_GISTS: readonly SampleGist[] = [
  { id: "370b892bbc4227b370433443d6ddf7d7", revision: "4b8850aac2afe55a33b5e70c1eca1c4d5c742677", title: "Grand Theft Auto VI" },
  { id: "9965a80c00dd927b6ccd567d13d65023", revision: "aad52a56e7a01bbf9e7aa463177c0b8385b495fa", title: "Artemis II" },
  { id: "6f3a716c466e346fbce6ba83345e3baf", revision: "78f0e278ea1774e3dc2aee4ad3995955b7cca337", title: "2026 FIFA World Cup" },
  { id: "95713764baab59cf21adecf08f91fd2b", revision: "7e353fe4f958537418a506e8fddf74bc6d68e78d", title: "2026 Winter Olympics" },
  { id: "209e763c1bc860efea8cbe6af4fa4fab", revision: "0e7846905a59e35a6ae90dacee1c1ff73c0b443d", title: "2026 Formula One World Championship" },
  { id: "0a45909671cc9882d937e3d4c3db1671", revision: "9e9bfd74f098ba691f89829df0a5f250f3ac0975", title: "The Odyssey (2026 film)" },
  { id: "e019f17415d750d77f5511d61f6b1cad", revision: "07ceb6b38c4a92cb50e71396d2edc6b5d4466918", title: "Project Hail Mary (film)" },
  { id: "8907cd8b38abf133e268d6c3096a9ff7", revision: "ae1408e7f57348261d497f6a3a66c30ff9bc5b4b", title: "Spider-Man: Brand New Day" },
  { id: "60a54dddf81ea8a9d42f287b4503467d", revision: "1b2bc2d5c951eaedc5aa05d589be9e1dd2feaca7", title: "Toy Story 5" },
  { id: "a5eacd940fb956ca21f40dc87395a680", revision: "360c4df82860e486a1e675045f1e18b0db59430c", title: "Dolly Parton" },
  { id: "a16c4fb6de828d3654dce3556742f850", revision: "83c39cde441b6253566f04d4552b3534b829f122", title: "Cleopatra" },
  { id: "7e16a2baac8f0a6414576077daf31139", revision: "b1a77e26155806b8ef928eb95bcd9719d85e27c4", title: "Wordle" },
];

/** A sample's folder in the file list: its title, lower case, with a dash for each run of other characters. */
export function sampleFolder(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sample";
}

/**
 * A gist description's summary and sample questions. The questions follow the
 * first " Try: ", separated by "|": "Hurricane Melissa (2025). Try: Which
 * island did it hit first? | How strong was it?", so a question can't hold a
 * "|". With no " Try: " the whole description is the summary and there are no
 * questions.
 */
export function gistQuestions(description: string | null | undefined): { summary: string; questions: string[] } {
  const d = (description ?? "").trim();
  const at = d.indexOf(" Try: ");
  if (at < 0) return { summary: d, questions: [] };
  return {
    summary: d.slice(0, at).trim(),
    questions: d
      .slice(at + " Try: ".length)
      .split("|")
      .map((q) => q.trim())
      .filter((q) => q !== ""),
  };
}

/** A gist file as the API lists it. `content` stops at 1 MB, and `truncated` says when it did. */
export type GistFile = { filename: string; content?: string; truncated?: boolean; raw_url?: string; size?: number };

/**
 * A gist's files in the order the API lists them, split into the .txt and .md
 * ones the Lab reads, each named "<folder>/<filename>", and the others' names.
 * The folder is `folderName` (a sample's) or "gist-<owner>-<first 7 of the id>",
 * without the owner when the gist is anonymous, so two gists' README.md don't
 * replace each other.
 */
export function gistFiles(
  gist: { id: string; owner?: { login?: string } | null; files?: Record<string, GistFile | null> },
  folderName?: string,
): {
  folder: string;
  readable: (GistFile & { name: string })[];
  skipped: string[];
} {
  const login = gist.owner?.login;
  const folder = folderName ?? `gist-${login ? `${login}-` : ""}${gist.id.slice(0, 7)}`;
  const readable: (GistFile & { name: string })[] = [];
  const skipped: string[] = [];
  for (const f of Object.values(gist.files ?? {})) {
    if (!f) continue;
    if (isTextFile(f.filename)) readable.push({ ...f, name: `${folder}/${f.filename}` });
    else skipped.push(f.filename);
  }
  return { folder, readable, skipped };
}

/** What to tell the reader when the GitHub API answers a gist request with `status`. */
export function gistProblem(status: number, rateLimitRemaining: string | null): string {
  if (status === 404) return "GitHub has no gist with that id. A secret gist works too, from its full link, but a deleted one doesn't.";
  if ((status === 403 || status === 429) && rateLimitRemaining === "0")
    return "GitHub lets a browser ask for 60 gists an hour without signing in, and this one has asked for that many. Try again within the hour, or add the files from your disk.";
  return `GitHub answered ${status}, so the Lab couldn't read the gist.`;
}

/** The chat: the system message, then one user message holding the paragraphs and then the question. */
export function buildMessages(paragraphs: string[], question: string): Message[] {
  const context = paragraphs.length > 0 ? paragraphs.join("\n\n") : "(no chunk matched the question)";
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

/**
 * Whether a resource the page loaded is one the models asked for: ONNX
 * Runtime's files under `ortDir`, a model file under `localModelPath`, or a
 * download from the Hugging Face Hub. The page's fonts, gists and anything
 * the hosting page loads are not.
 */
export function modelResource(url: string, ortDir: string, localModelPath: string): boolean {
  if (url.startsWith(ortDir)) return true;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return u.hostname === HUB_HOST || u.pathname.startsWith(localModelPath.replace(/\/*$/, "/"));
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

/** The weights' number formats Transformers.js loads, and the suffix each gives the file: "onnx/model_q4f16.onnx". */
export const DTYPE_SUFFIX = { fp32: "", fp16: "_fp16", q8: "_quantized", q4: "_q4", q4f16: "_q4f16" } as const;
export type Dtype = keyof typeof DTYPE_SUFFIX;
/** How an embedder squeezes a text's token vectors into one: their average, or the first ([CLS]) token's. */
export type Pooling = "mean" | "cls";
/** Which of the Lab's two models: the usage events name them so too. */
export type ModelKind = "generator" | "embedder";

/** The listed models' short names, as the menus and the usage events give them. */
export type ModelId =
  | "qwen3-0.6b"
  | "smollm2-360m"
  | "lfm2-1.2b"
  | "gemma3-1b"
  | "all-minilm-l6-v2"
  | "bge-small-en-v1.5"
  | "arctic-embed-xs"
  | "multilingual-e5-small"
  | "all-mpnet-base-v2"
  | "nomic-embed-v1.5";

/** A model the Lab loads: one from its lists, downloaded from Hugging Face or picked as a folder, or any other model folder the reader picks. */
export type ModelSpec = {
  /** Its short name, or "other" for a folder that holds none of the listed models. */
  id: ModelId | "other";
  /** Its name for people: "Qwen3 0.6B". */
  name: string;
  /** What it does, for messages: "the generator". */
  role: string;
  /** The step that picks it: "1a". */
  step: string;
  /** The folder the hf command downloads into, and the name Transformers.js loads it under. */
  folder: string;
  files: readonly { path: string; what: string; size: number }[];
  /** Where the opt-in download comes from: a Hugging Face repo at a pinned commit, so the files can't change under the Lab. Null for a model only on the reader's disk. */
  hub: { repo: string; revision: string } | null;
  /** The weights' format. */
  dtype: Dtype;
  /** An embedder's pooling, and the labels it expects before a question and before a passage. */
  pooling?: Pooling;
  prefix?: { query: string; passage: string };
  /** A listed model's size in millions of parameters, and a sentence or two on what it is, for the blurb under its menu. */
  params?: number;
  about?: string;
};

/**
 * What each listed model is, for people. Parameter counts are the original
 * repos' on the Hub (Qwen3's is its model card's, which leaves out a copy of
 * its word table); how much text an embedder reads is its
 * sentence_bert_config.json's max_seq_length.
 */
const ABOUT: Record<ModelId, { params: number; about: string }> = {
  "qwen3-0.6b": { params: 600, about: "The smallest of Alibaba's Qwen3 models (2025). It can reason step by step before it answers; the Lab turns that off." },
  "smollm2-360m": { params: 362, about: "Hugging Face's small model (2024), trained on 4 trillion tokens of web pages, code and maths. Quick, but often wrong on details." },
  "lfm2-1.2b": { params: 1170, about: "Liquid AI's model for phones and laptops (2025). It mixes short convolutions with attention, which makes it fast for its size." },
  "gemma3-1b": { params: 1000, about: "The smallest of Google's Gemma 3 models (2025). The bigger ones also read images; this one reads only text." },
  "all-minilm-l6-v2": { params: 23, about: "A small, fast English model from the sentence-transformers project (2021), trained on over a billion pairs of related sentences. Reads up to 256 tokens of a chunk." },
  "bge-small-en-v1.5": { params: 33, about: "From the Beijing Academy of Artificial Intelligence (2023), built for English search. It needs a label before the question. Reads up to 512 tokens." },
  "arctic-embed-xs": { params: 23, about: "Snowflake's smallest search model (2024): all-MiniLM-L6-v2 trained further on questions and the passages that answer them. Reads up to 512 tokens." },
  "multilingual-e5-small": { params: 118, about: "Microsoft's E5 for about 100 languages (2023). Most of its size is its large vocabulary. It needs query: and passage: labels. Reads up to 512 tokens." },
  "all-mpnet-base-v2": { params: 109, about: "The sentence-transformers project's bigger English model (2021): slower than MiniLM, with 768 numbers per text. Reads up to 384 tokens." },
  "nomic-embed-v1.5": { params: 137, about: "Nomic AI's open search model (2024), with 768 numbers per text. It needs search_query: and search_document: labels. Reads up to 8,192 tokens." },
};

/** A size in millions of parameters, in words: "23 million parameters", "1.2 billion parameters". */
export function formatParams(millions: number): string {
  if (millions < 600) return `${millions} million parameters`;
  return `${(millions / 1000).toFixed(1).replace(/\.0$/, "")} billion parameters`;
}

/** The blurb under a model's menu: its size, then what it is. Empty for a model from a folder. */
export function modelBlurb(spec: ModelSpec): string {
  return spec.params && spec.about ? `${formatParams(spec.params)}. ${spec.about}` : "";
}

const SHAPE = { path: "config.json", what: "the model's shape", size: 0 };
const GEN_CONFIG = { path: "generation_config.json", what: "its default generation settings", size: 0 };
const TOKENS = { path: "tokenizer.json", what: "its vocabulary: how text becomes tokens", size: 0 };
const TEMPLATE = { path: "tokenizer_config.json", what: "its chat template", size: 0 };
const CAPS = { path: "tokenizer_config.json", what: "how it splits and caps text", size: 0 };
const weightsFile = (dtype: Dtype, size: number) => ({ path: `onnx/model${DTYPE_SUFFIX[dtype]}.onnx`, what: `the weights, about ${aboutSize(size)}`, size });

/**
 * A generator from the list: its four small files' sizes, then its weights'
 * (q4f16), at the pinned commit. A model over about 600 MB has `data`: its
 * .onnx file holds only the graph, and the weights are external data beside
 * it, since ONNX Runtime's WebAssembly memory (4 GB at most) can't hold the
 * copies it makes of a weights file of 1 GB or more.
 */
function generator(id: ModelId, name: string, repo: string, revision: string, sizes: [number, number, number, number, number], data?: number): ModelSpec {
  const [config, gen, tokens, template, weights] = sizes;
  return {
    id,
    name,
    role: "the generator",
    step: "1b",
    folder: id,
    files: [
      { ...SHAPE, size: config },
      { ...GEN_CONFIG, size: gen },
      { ...TOKENS, size: tokens },
      { ...TEMPLATE, size: template },
      ...(data === undefined
        ? [weightsFile("q4f16", weights)]
        : [
            { path: "onnx/model_q4f16.onnx", what: "the model's graph", size: weights },
            { path: "onnx/model_q4f16.onnx_data", what: `the weights, about ${aboutSize(data)}`, size: data },
          ]),
    ],
    hub: { repo, revision },
    dtype: "q4f16",
    ...ABOUT[id],
  };
}

/** An embedder from the list: its three small files' sizes, then its weights' at `dtype`, with its pooling and labels. */
function embedder(
  id: ModelId,
  name: string,
  repo: string,
  revision: string,
  dtype: Dtype,
  sizes: [number, number, number, number],
  pooling: Pooling,
  prefix: { query: string; passage: string } = { query: "", passage: "" },
): ModelSpec {
  const [config, tokens, caps, weights] = sizes;
  return {
    id,
    name,
    role: "the embedder",
    step: "1a",
    folder: id,
    files: [{ ...SHAPE, size: config }, { ...TOKENS, size: tokens }, { ...CAPS, size: caps }, weightsFile(dtype, weights)],
    hub: { repo, revision },
    dtype,
    pooling,
    prefix,
    ...ABOUT[id],
  };
}

/** BGE's and Arctic's label for a question; a passage goes in as it is. */
const BGE_QUERY = "Represent this sentence for searching relevant passages: ";

/**
 * The generators the menu offers, smallest-first after Qwen3 0.6B, the
 * default. Each is a Transformers.js ONNX export with a q4f16 file and a chat
 * template in tokenizer_config.json, at the commit the sizes were read from.
 * The bigger two keep their weights as external data (see generator()):
 * Llama 3.2 1B and Qwen3 1.7B as single files of 1.2 and 1.4 GB failed to
 * load in Firefox with std::bad_alloc. Qwen2.5 0.5B Instruct and Llama 3.2
 * 1B's split export loaded in Chrome on an Intel Xe GPU but wrote only
 * repeated words, so they're left out; they still load from a folder.
 */
export const GENERATORS: readonly ModelSpec[] = [
  generator("qwen3-0.6b", "Qwen3 0.6B", "onnx-community/Qwen3-0.6B-ONNX", "79346d370dfae34801d26993fda9ae2372900fd0", [912, 219, 9_117_040, 10_369, 569_789_750]),
  generator("smollm2-360m", "SmolLM2 360M Instruct", "HuggingFaceTB/SmolLM2-360M-Instruct", "a10cc1512eabd3dde888204e902eca88bddb4951", [846, 132, 2_104_556, 3_764, 272_737_275]),
  generator("lfm2-1.2b", "LFM2 1.2B", "onnx-community/LFM2-1.2B-ONNX", "dd095948cf23919ef2fcb635a156ce59975f35ff", [1_528, 136, 3_296_940, 93_557, 183_108], 760_279_040),
  generator("gemma3-1b", "Gemma 3 1B", "onnx-community/gemma-3-1b-it-ONNX", "a58439f40017d3b99c7d378ff525e54e0ba08ebf", [1_975, 244, 20_323_013, 2_327, 461_341], 763_067_904),
];

/**
 * The embedders the menu offers, all-MiniLM-L6-v2 (the default) first, all
 * fp32, each with the pooling it was trained with and the labels its model
 * card asks for. Not fp16: Transformers.js checks fp16 support on the
 * browser's default GPU rather than on the Lab's device, and refuses fp16
 * when that GPU lacks shader-f16 (a laptop's NVIDIA GPU under Chrome on
 * Linux, while the Lab runs on its Intel one). q4f16 skips that check.
 */
export const EMBEDDERS: readonly ModelSpec[] = [
  embedder("all-minilm-l6-v2", "all-MiniLM-L6-v2", "Xenova/all-MiniLM-L6-v2", "751bff37182d3f1213fa05d7196b954e230abad9", "fp32", [650, 711_661, 366, 90_387_606], "mean"),
  embedder("bge-small-en-v1.5", "bge-small-en-v1.5", "Xenova/bge-small-en-v1.5", "ea104dacec62c0de699686887e3f920caeb4f3e3", "fp32", [683, 711_396, 366, 133_093_490], "cls", { query: BGE_QUERY, passage: "" }),
  embedder("arctic-embed-xs", "snowflake-arctic-embed-xs", "Snowflake/snowflake-arctic-embed-xs", "d8c86521100d3556476a063fc2342036d45c106f", "fp32", [737, 711_649, 1_433, 90_387_631], "cls", { query: BGE_QUERY, passage: "" }),
  embedder("multilingual-e5-small", "multilingual-e5-small", "Xenova/multilingual-e5-small", "761b726dd34fb83930e26aab4e9ac3899aa1fa78", "fp32", [658, 17_082_730, 443, 470_268_533], "mean", { query: "query: ", passage: "passage: " }),
  embedder("all-mpnet-base-v2", "all-mpnet-base-v2", "Xenova/all-mpnet-base-v2", "e086c5e0b3a57b0ce46dd6d9c0662948860b35f3", "fp32", [591, 710_944, 357, 435_826_547], "mean"),
  embedder("nomic-embed-v1.5", "nomic-embed-text-v1.5", "nomic-ai/nomic-embed-text-v1.5", "e9b6763023c676ca8431644204f50c2b100d9aab", "fp32", [2_538, 711_396, 1_191, 547_310_275], "mean", { query: "search_query: ", passage: "search_document: " }),
];

/** Qwen3 0.6B, q4f16: writes the answer by default. */
export const GENERATOR = GENERATORS[0];
/** all-MiniLM-L6-v2, fp32: turns text into 384 numbers by default. */
export const EMBEDDER = EMBEDDERS[0];

/** The texts as the embedder should read them: each after its label for a question or a passage, if it has one. */
export function embedInputs(spec: ModelSpec, texts: string[], kind: "query" | "passage"): string[] {
  const label = spec.prefix?.[kind] ?? "";
  return texts.map((t) => label + t);
}

/** A size for people, rounded: "670 MB", "1.4 GB". */
export function aboutSize(bytes: number): string {
  return bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
}

const isWeights = (path: string) => /\.onnx(_data(_\d+)?)?$/.test(path);

/** The weights' bytes: the .onnx file and any external data beside it. */
export function weightsBytes(spec: ModelSpec): number {
  return spec.files.filter((f) => isWeights(f.path)).reduce((s, f) => s + f.size, 0);
}

/**
 * A failed load's message, with what it means when ONNX Runtime ran out of
 * WebAssembly memory (std::bad_alloc): a weights file of 1 GB or more in one
 * piece, which the Lab can't fix, or a browser short of memory.
 */
export function explainLoadError(message: string, spec: ModelSpec): string {
  if (/does not support fp16/.test(message))
    return `${message} Transformers.js asks the browser's default GPU whether it can run fp16, and on this computer that GPU can't, though the one the Lab uses can. Pick an fp32 or q4f16 model instead.`;
  if (!/bad_alloc/.test(message)) return message;
  const single = spec.files.find((f) => f.path.endsWith(".onnx") && f.size >= 1e9);
  if (single && !spec.files.some((f) => f.path.startsWith(`${single.path}_data`)))
    return `${message}. ${spec.name}'s weights are one ${aboutSize(single.size)} file, and ONNX Runtime's WebAssembly memory (4 GB at most) can't hold the copies it makes of a file that big. Pick a model whose weights are split into an .onnx_data file beside the .onnx file.`;
  return `${message}. The browser ran out of memory setting the model up. Close other tabs and try again, or pick a smaller model.`;
}

/** About how many GB of free memory a generator needs on the GPU: its weights and their working space, in half GBs, at least 1. */
export function memoryNeed(spec: ModelSpec): number {
  return Math.max(1, Math.ceil((weightsBytes(spec) * 1.75) / 5e8) / 2);
}

/** The hf command that downloads the model's files at its commit into ~/Downloads/<folder>. */
export function hfCommand(spec: ModelSpec): string {
  if (!spec.hub) return "";
  const weights = spec.files.find((f) => f.path.endsWith(".onnx"))!.path;
  return `hf download ${spec.hub.repo} --revision ${spec.hub.revision} --include "*.json" --include "${weights}*" --local-dir ~/Downloads/${spec.folder}`;
}

/** The model's folder as a tree: the files at the top, then onnx/ with the weights and their size. */
export function folderTree(spec: ModelSpec): string {
  const top = spec.files.filter((f) => !f.path.includes("/"));
  const inner = spec.files.filter((f) => f.path.startsWith("onnx/"));
  const lines = [`${spec.folder}/`, ...top.map((f) => `├── ${f.path}`), "└── onnx/"];
  inner.forEach((f, i) => lines.push(`    ${i === inner.length - 1 ? "└──" : "├──"} ${f.path.slice(5)}${f.size >= 1e6 ? `    about ${aboutSize(f.size)}` : ""}`));
  return lines.join("\n");
}

/** The listed model a folder holds, every file at its size, or null. */
export function matchCurated(files: Map<string, { size: number }>, list: readonly ModelSpec[]): ModelSpec | null {
  return list.find((s) => s.files.every((f) => files.get(f.path)?.size === f.size)) ?? null;
}

/** The weights to try in a folder, best first: the chosen model's format, then the kind's usual order. */
const DTYPE_ORDER: Record<ModelKind, Dtype[]> = { generator: ["q4f16", "q4", "fp16", "q8", "fp32"], embedder: ["fp32", "q4f16", "q4", "q8", "fp16"] };

const parse = (text: string | undefined): Record<string, unknown> | null => {
  if (text === undefined) return null;
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/** The small files folderModel reads, by their text: tokenizer_config.json, 1_Pooling/config.json and config_sentence_transformers.json. */
export type FolderTexts = { tokenizerConfig?: string; pooling?: string; sentenceTransformers?: string };
/** The paths of the files FolderTexts holds. */
export const FOLDER_TEXTS = { tokenizerConfig: "tokenizer_config.json", pooling: "1_Pooling/config.json", sentenceTransformers: "config_sentence_transformers.json" } as const;

/**
 * The model in a folder the reader picked for `chosen`'s step: a listed model
 * when the folder holds one, file for file; otherwise any Transformers.js
 * ONNX model, at the first format it has (`chosen`'s first), with its
 * external data. A generator needs a chat template; an embedder takes its
 * pooling and labels from its sentence-transformers files, if it has them.
 * `problem` is null when the folder isn't a model folder at all, so
 * checkFolder can say what was picked instead.
 */
export function folderModel(chosen: ModelSpec, folder: string, files: Map<string, { size: number }>, texts: FolderTexts): { spec: ModelSpec; problem?: undefined } | { spec: null; problem: string | null } {
  const kind: ModelKind = chosen.role === "the embedder" ? "embedder" : "generator";
  const curated = matchCurated(files, kind === "generator" ? GENERATORS : EMBEDDERS);
  if (curated) return { spec: curated };
  const core = [SHAPE, ...(kind === "generator" ? [TOKENS, TEMPLATE] : [TOKENS, CAPS])];
  const dtype = [chosen.dtype, ...DTYPE_ORDER[kind]].find((d) => files.has(`onnx/model${DTYPE_SUFFIX[d]}.onnx`));
  if (!dtype || !core.every((f) => files.has(f.path))) return { spec: null, problem: null };
  const weights = `onnx/model${DTYPE_SUFFIX[dtype]}.onnx`;
  const data: string[] = [];
  for (let i = 0; files.has(`${weights}_data${i === 0 ? "" : `_${i}`}`); i++) data.push(`${weights}_data${i === 0 ? "" : `_${i}`}`);
  const sized = (f: { path: string; what: string }) => ({ ...f, size: files.get(f.path)!.size });
  const list = [
    ...core.slice(0, 1).map(sized),
    ...(kind === "generator" && files.has(GEN_CONFIG.path) ? [sized(GEN_CONFIG)] : []),
    ...core.slice(1).map(sized),
    sized({ path: weights, what: "the weights" }),
    ...data.map((path) => sized({ path, what: "the rest of the weights" })),
  ];
  const spec: ModelSpec = { id: "other", name: `"${folder}"`, role: chosen.role, step: chosen.step, folder, files: list, hub: null, dtype };
  if (kind === "generator") {
    const template = parse(texts.tokenizerConfig)?.chat_template;
    if (!template) return { spec: null, problem: `"${folder}" has no chat template in tokenizer_config.json, so the Lab can't turn its messages into a prompt for this model. Pick an instruct or chat model.` };
    return { spec };
  }
  const pool = parse(texts.pooling);
  const prompts = (parse(texts.sentenceTransformers)?.prompts ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    spec: {
      ...spec,
      pooling: pool?.pooling_mode_cls_token === true ? "cls" : "mean",
      prefix: { query: text(prompts.query), passage: text(prompts.document ?? prompts.passage) },
    },
  };
}

/** What a guessed pooling or guessed labels may cost, said on the line that guesses. */
const GUESS_COST = "If the guess is wrong, retrieval finds worse chunks.";

/**
 * An embedder's pooling and labels, as lines for the folder's list, each
 * saying where it came from: the list, the folder's sentence-transformers
 * file, or the Lab's guess when the folder has no such file. A wrong guess
 * still loads and answers, only with worse retrieval, so the reader needs
 * to see it. Empty for a generator.
 */
export function embedderSettings(spec: ModelSpec, texts: FolderTexts): string[] {
  if (!spec.pooling) return [];
  const listed = spec.id !== "other";
  const pooling = spec.pooling === "cls" ? "the first token (CLS)" : "the mean of every token";
  const poolFrom = listed ? "as listed" : texts.pooling !== undefined ? `from ${FOLDER_TEXTS.pooling}` : `a guess: the folder has no ${FOLDER_TEXTS.pooling}. ${GUESS_COST}`;
  const { query = "", passage = "" } = spec.prefix ?? {};
  const label = (l: string) => (l ? `"${l}"` : "none");
  const labels = query || passage ? `${label(query)} before the question, ${label(passage)} before each chunk` : "none";
  const st = FOLDER_TEXTS.sentenceTransformers;
  const labelsFrom = listed
    ? "as listed"
    : query || passage
      ? `from ${st}`
      : texts.sentenceTransformers === undefined
        ? `a guess: the folder has no ${st}. ${GUESS_COST}`
        : `a guess: ${st} lists no prompts.`;
  const end = (line: string) => (line.endsWith(".") ? line : `${line}.`);
  return [end(`Pooling: ${pooling}, ${poolFrom}`), end(`Labels: ${labels}, ${labelsFrom}`)];
}

export type FileCheck = { path: string; what: string; size: number | null };

const weightsOf = (spec: ModelSpec) => spec.files.find((f) => f.path.endsWith(".onnx"))!.path;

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

/** A uniform scale and shift on the map: a point (x, y) goes to (x × k + dx, y × k + dy). */
export type MapFit = { k: number; dx: number; dy: number };

/**
 * The fit that puts `bounds` ([[x0, y0], [x1, y1]]) in the middle of a `width` × `height` box,
 * `margin` inside every edge. It only ever shrinks (k ≤ 1): it pulls in what pokes past the
 * edges, the outer contour rings, and never blows a small picture up.
 */
export function fitBounds(bounds: [[number, number], [number, number]], { width, height, margin }: { width: number; height: number; margin: number }): MapFit {
  const [[x0, y0], [x1, y1]] = bounds;
  const room = (span: number, size: number) => (span > 0 ? Math.max(0, size - 2 * margin) / span : Infinity);
  const k = Math.min(1, room(x1 - x0, width), room(y1 - y0, height));
  return { k, dx: width / 2 - ((x0 + x1) / 2) * k, dy: height / 2 - ((y0 + y1) / 2) * k };
}

/** The chunk-size slider's range, in words. Above about 190 words MiniLM reads only a chunk's start (256 tokens); the other listed embedders read more. */
export const SIZE_RANGE = { min: 10, max: 200, step: 10 };
/** The overlap slider's step; its range is 0 to half the size. */
export const OVERLAP_STEP = 5;

/** The overlap a size allows, at most half of it, so a chunk always starts at least half a chunk after the last. */
export function clampOverlap(size: number, overlap: number): { overlap: number; max: number; lowered: boolean } {
  const max = Math.floor(size / 2);
  return { overlap: Math.min(overlap, max), max, lowered: overlap > max };
}

export type LabelSpot = { x: number; y: number; anchor: "start" | "end" };

/** The map's zoom range: 1 shows every chunk. */
export const MAP_MAX_ZOOM = 40;

/**
 * The map's height for a width and the room under its top in its stage (null
 * when the stage isn't laid out): 0.7 of the width, but no more than the room,
 * so the question and its chunks show without scrolling the stage. It never
 * gets flatter than 0.45 of the width, or 240px.
 */
export function mapHeight(width: number, room: number | null): number {
  const tall = Math.round(width * 0.7);
  if (room === null) return tall;
  return Math.min(tall, Math.max(room, 240, Math.round(width * 0.45)));
}

/** Each chunk's place by distance from the question on the map (2 axes only), in chunk order: 1 = nearest. */
export function mapRanks(points: readonly (readonly [number, number])[], q: readonly [number, number]): number[] {
  const d = points.map((p) => Math.hypot(p[0] - q[0], p[1] - q[1]));
  const order = d.map((_, i) => i).sort((a, b) => d[a] - d[b] || a - b);
  const ranks = new Array<number>(points.length);
  order.forEach((i, k) => (ranks[i] = k + 1));
  return ranks;
}

/** "1st", "2nd", "3rd", "4th", "11th", "22nd". */
export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

/** How a chunk's place on the map compares with its score's: within one place, the map agrees. */
export function mapAgreement(rank: number, mapRank: number): { agrees: boolean; text: string } {
  const off = mapRank - rank;
  if (Math.abs(off) <= 1) return { agrees: true, text: "the map agrees" };
  return { agrees: false, text: off > 0 ? `the map puts it ${off} places further` : `the map puts it ${-off} places closer` };
}

const STOP_WORDS = new Set(
  "the a an and or but of to in on at by for with from as is are was were be been being it its this that these those what when where which who whom whose why how did does do my your our their his her them they you we i me not no yes than then so if into out up down over under about after before can could would should will".split(" "),
);

/** The question's words worth marking in a chunk: 3 letters or more, not a common word, each once, lower case. */
export function questionWords(question: string): string[] {
  return [...new Set(question.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [])].filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

/** `text` cut into pieces, `marked` where a piece starts with one of `words` at a word's start (so "wreck" marks "wrecked"). */
export function markWords(text: string, words: readonly string[]): { text: string; marked: boolean }[] {
  if (words.length === 0 || text === "") return text === "" ? [] : [{ text, marked: false }];
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join("|")})[\\p{L}\\p{N}']*`, "giu");
  const out: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), marked: false });
    out.push({ text: m[0], marked: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), marked: false });
  return out;
}

/** How many colours the map's contour lines step through, sparse to crowded (lab.css: .lab-relief-0 to -8). */
export const RELIEF_STEPS = 9;

/** The colour step for contour `k` of `n`, lowest density first: 0 to RELIEF_STEPS - 1. */
export function reliefStep(k: number, n: number): number {
  return n <= 1 ? RELIEF_STEPS - 1 : Math.round((k / (n - 1)) * (RELIEF_STEPS - 1));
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

/** The model's repo and commit; only a listed model has them, so only it downloads. */
export function hubOf(spec: ModelSpec): { repo: string; revision: string } {
  if (!spec.hub) throw new Error(`${spec.name} isn't on the Lab's list, so it has no download.`);
  return spec.hub;
}

/** A file's URL at the model's pinned commit. */
export function hubUrl(spec: ModelSpec, path: string): string {
  const hub = hubOf(spec);
  return `https://${HUB_HOST}/${hub.repo}/resolve/${hub.revision}/${path}`;
}

/** The download's size in bytes: every file the model needs, at the pinned commit. */
export function modelSize(spec: ModelSpec): number {
  return spec.files.reduce((sum, f) => sum + f.size, 0);
}

/** The model's folder in the browser's storage: its folder name and short commit. */
export function storeFolder(spec: ModelSpec): string {
  return `${spec.folder}@${hubOf(spec).revision.slice(0, 7)}`;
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

/** Which tab of the WebGPU help fits this browser: Edge says Edg/ and Chrome/, Firefox says Firefox/, Safari neither. */
export function helpTab(userAgent: string): "chrome" | "firefox" | "other" {
  if (/Firefox\//.test(userAgent)) return "firefox";
  if (/Chrome\/|Chromium\/|Edg\//.test(userAgent)) return "chrome";
  return "other";
}

/** The storage line in step 1, from navigator.storage.estimate(). */
export function storageSummary(estimate: { usage?: number; quota?: number }): string {
  const { usage, quota } = estimate;
  if (usage === undefined || quota === undefined) return "This browser doesn't say how much the site stores.";
  if (usage === 0) return `This site stores nothing in this browser (it may use up to ${formatBytes(quota)}).`;
  return `This site stores ${formatBytes(usage)} in this browser, of ${formatBytes(quota)} it may use.`;
}

/** A warning before the download on a device with little memory for the chosen generator (navigator.deviceMemory, in GB, Chrome only, and never above 8); null when there's none to give. */
export function memoryWarning(deviceMemory: number | undefined, spec: ModelSpec = GENERATOR): string | null {
  const need = memoryNeed(spec);
  if (deviceMemory === undefined || deviceMemory >= Math.max(4, need * 2)) return null;
  return `This device reports ${deviceMemory} GB of memory. The download may finish but the load fail: the generator needs about ${need} GB free for the GPU.`;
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
