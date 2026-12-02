// The Lab's pure logic, with no DOM and no model, so it tests on its own:
// splitting pasted text into paragraphs, keyword-overlap retrieval, the
// prompt's messages, and mapping the model URLs Transformers.js asks for to
// the files of a picked folder.

import type { Message } from "../vendor/transformers.web.js";

/** The system message, word for word. */
export const SYSTEM_PROMPT = "Answer only from the context. If the answer isn't there, say you don't know.";

/** How many paragraphs go into the prompt. */
export const TOP_K = 3;

/** Paragraphs are separated by one or more blank lines; each is trimmed, and empty ones are dropped. */
export function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** The distinct lowercase words of a text, 3 letters or longer. A word is a run of letters and digits. */
export function keywords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((w) => w.length >= 3));
}

export type Scored = { index: number; text: string; score: number; shared: string[] };

/** Each paragraph's score: how many of the question's keywords it contains. */
export function scoreParagraphs(paragraphs: string[], question: string): Scored[] {
  const asked = keywords(question);
  return paragraphs.map((text, index) => {
    const have = keywords(text);
    const shared = [...asked].filter((w) => have.has(w));
    return { index, text, score: shared.length, shared };
  });
}

/**
 * The top `k` paragraphs by score, best first; a tie keeps the earlier
 * paragraph first. A paragraph sharing no keyword is never picked, so an
 * unrelated question gets fewer than `k`, or none.
 */
export function retrieve(text: string, question: string, k = TOP_K): Scored[] {
  return scoreParagraphs(splitParagraphs(text), question)
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, k);
}

/** The chat: the system message, then one user message holding the paragraphs and then the question. */
export function buildMessages(paragraphs: string[], question: string): Message[] {
  const context = paragraphs.length > 0 ? paragraphs.join("\n\n") : "(no paragraph matched the question)";
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `Context:\n\n${context}\n\nQuestion: ${question.trim()}` },
  ];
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

/** The files in the model folder the Lab needs (Transformers.js asks for these and no others), with what each is for. */
export const MODEL_FILES = [
  { path: "config.json", what: "the model's shape" },
  { path: "generation_config.json", what: "its default generation settings" },
  { path: "tokenizer.json", what: "its vocabulary: how text becomes tokens" },
  { path: "tokenizer_config.json", what: "its chat template" },
  { path: "onnx/model_q4f16.onnx", what: "the weights, about 570 MB" },
] as const;

export type FileCheck = { path: string; what: string; size: number | null };

/**
 * Whether a picked folder holds the model: each file the Lab needs with its
 * size (null when missing), and, when something is missing, what the reader
 * most likely picked instead.
 */
export function checkFolder(folder: string, files: Map<string, { size: number }>): { checks: FileCheck[]; ok: boolean; hint: string | null } {
  const checks = MODEL_FILES.map(({ path, what }) => ({ path, what, size: files.get(path)?.size ?? null }));
  const ok = checks.every((c) => c.size !== null);
  if (ok) return { checks, ok, hint: null };
  const paths = [...files.keys()];
  const weights = MODEL_FILES[MODEL_FILES.length - 1].path;
  let hint: string;
  if (files.has("model_q4f16.onnx") || (folder === "onnx" && !files.has("config.json"))) {
    hint = `That's the "onnx" folder inside the model folder. Pick the folder above it, the one holding config.json.`;
  } else {
    const nested = paths.find((p) => p.endsWith(`/${weights}`));
    if (nested) {
      const inner = nested.slice(0, -weights.length - 1);
      hint = `The model is in "${folder}/${inner}". Pick that folder instead of "${folder}".`;
    } else if (files.has("config.json")) {
      hint = `This looks like the model folder, but files are missing. Download them with the hf command above (it fetches only what's missing).`;
    } else {
      hint = `"${folder}" doesn't look like the model folder: there's no config.json in it. Pick the folder the hf command downloaded into.`;
    }
  }
  return { checks, ok, hint };
}
