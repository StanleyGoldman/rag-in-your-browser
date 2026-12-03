// PROTOTYPE (prototype/lab-layout): a fake runtime slow and plausible enough
// to judge layouts with, no GPU needed. Throwaway.
//
// - GPU: always a shader-f16 adapter.
// - Store: in memory, mirrored to sessionStorage so switching variants (a page
//   reload) keeps the "downloaded" models; the switcher's "Reset" clears it.
//   Downloads run at ~90 MB/s, honour Cancel and resume from whole parts.
// - Loads: weight progress over about a second, then a GPU set-up pause.
// - Embedder: a hashed bag of words with a few synonyms, so the sample's hard
//   question ("When did the storm wreck the boat shed?") finds the hurricane.
// - Generator: with context, it answers with the best-matching sentence; alone,
//   it hedges. Streams at ~28 tok/s.

import type { Message } from "@huggingface/transformers";
import { F16 } from "../fake-runtime";
import { COMPLETE_MARKER, PART_SIZE, partPath, type ModelSpec } from "../logic";
import type { Embedder, Generator, LoadProgress, Runtime } from "../runtime";

const KEY = "PROTOTYPE-lab-layout-store";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Saved = Record<string, Record<string, number>>;
function readSaved(): Saved {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Saved;
  } catch {
    return {};
  }
}
function writeSaved(s: Saved) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: memory only */
  }
}
export function resetDemoStore() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
}

/** The parts a download has written once `done` bytes are in, as store.ts lays them out. */
function entriesFor(spec: ModelSpec, done: number, complete: boolean): Record<string, number> {
  const out: Record<string, number> = {};
  let left = done;
  for (const f of spec.files) {
    const have = Math.min(left, f.size);
    left -= have;
    const whole = have === f.size ? Math.ceil(f.size / PART_SIZE) : Math.floor(have / PART_SIZE);
    for (let i = 0; i < whole; i++) out[partPath(f.path, i)] = Math.min(PART_SIZE, f.size - i * PART_SIZE);
    if (have < f.size) break;
  }
  if (complete) out[COMPLETE_MARKER] = 1;
  return out;
}
const sum = (o: Record<string, number>) => Object.entries(o).reduce((s, [k, v]) => (k === COMPLETE_MARKER ? s : s + v), 0);

// ---- the embedder: words → canonical tokens → hashed vector ----
const STOP = new Set("a an the of to in on at by for from and or but is are was were be been it its this that with as what when where who which how did do does can could would there their them they he she his her him".split(" "));
const SYN: Record<string, string> = {
  storm: "storm", hurricane: "storm", gale: "storm", weather: "storm", wind: "storm",
  wreck: "damage", wash: "damage", washed: "damage", destroy: "damage", damage: "damage", crack: "damage", cracked: "damage", away: "damage",
  shed: "boathouse", boathouse: "boathouse",
  light: "light", lighthouse: "light", lamp: "light", beacon: "light", lens: "light", flash: "light",
  keeper: "keeper", kept: "keeper", keep: "keeper",
  ticket: "price", cost: "price", price: "price", much: "price",
  tall: "height", feet: "height", height: "height",
  bird: "bird", tern: "bird", nest: "bird",
  built: "build", build: "build", year: "when",
};
function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((w) => !STOP.has(w))
    .map((w) => SYN[w] ?? SYN[w.replace(/(ing|ed|es|s)$/, "")] ?? w.replace(/(ing|ed|es|s)$/, ""));
}
function hash(s: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const DIM = 384;
function embedOne(text: string): Float32Array {
  const v = new Float32Array(DIM);
  v[0] = 0.6; // everything shares a little meaning, so unrelated text scores above 0
  for (const t of tokens(text)) for (let k = 0; k < 3; k++) {
    const h = hash(t, k);
    v[1 + (h % (DIM - 1))] += h & 1 ? 1 : -1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

// ---- the generator ----
function chatTemplate(messages: Message[]): string {
  return messages.map((m) => `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`).join("") + "<|im_start|>assistant\n<think>\n\n</think>\n\n";
}
function answerFor(messages: Message[]): string {
  const user = String(messages[messages.length - 1].content);
  if (messages[0].role !== "system") {
    return `I'm not sure what you're referring to with "${user.trim()}" There are many places it could be. If you tell me which one you mean, I can try to help. In general, a local historical society or visitor centre would be a good place to ask.`;
  }
  const [, ctx = "", q = ""] = /Context:\n\n([\s\S]*)\n\nQuestion: ([\s\S]*)$/.exec(user) ?? [];
  const want = new Set(tokens(q));
  let best = "";
  let bestScore = 0;
  for (const s of ctx.split(/(?<=[.!?])\s+/)) {
    const score = tokens(s).filter((t) => want.has(t)).length;
    if (score > bestScore) [best, bestScore] = [s, score];
  }
  return bestScore === 0 ? "I don't know. The context doesn't say." : `According to the context: ${best}`;
}
function demoGenerator(): Generator {
  return {
    promptText: chatTemplate,
    countTokens: (text) => Math.ceil(text.length / 4),
    async generate(messages, on) {
      await sleep(250 + chatTemplate(messages).length / 6);
      for (const piece of answerFor(messages).split(/(?=\s)/)) {
        on.token();
        on.text(piece);
        await sleep(35);
      }
    },
    dispose: async () => {},
  };
}

async function fakeLoad(spec: ModelSpec | undefined, onProgress: (p: LoadProgress) => void, ms: number) {
  const file = spec?.files[spec.files.length - 1];
  const total = file?.size ?? 1;
  const name = file?.path ?? "onnx/model.onnx";
  for (let i = 1; i <= 10; i++) {
    await sleep(ms / 10);
    onProgress({ status: "progress", file: name, loaded: (total * i) / 10, total });
  }
  onProgress({ status: "done", file: name });
  await sleep(ms * 0.8);
}

export function demoRuntime(specs: { generator: ModelSpec; embedder: ModelSpec }): Runtime {
  const saved = readSaved();
  const RATE = 90 * 1024 * 1024;
  return {
    gpu: { requestAdapter: async () => F16 },
    deviceMemory: undefined,
    storageEstimate: async () => {
      const usage = Object.values(readSaved()).reduce((s, o) => s + sum(o), 0);
      return { usage, quota: 60 * 2 ** 30 };
    },
    configure: () => {},
    loadGenerator: async (_name, _device, onProgress) => (await fakeLoad(specs.generator, onProgress, 1400), demoGenerator()),
    loadEmbedder: async (_name, _device, onProgress): Promise<Embedder> => {
      await fakeLoad(specs.embedder, onProgress, 500);
      return {
        embed: async (ts) => (await sleep(20 + ts.length * 8), ts.map(embedOne)),
        dispose: async () => {},
      };
    },
    store: {
      available: () => true,
      list: async (spec) => new Map(Object.entries(saved[spec.hub.repo] ?? {})),
      // Stand-ins with the right sizes: only the fake loads read them.
      files: async (spec) => new Map(spec.files.map((f) => [f.path, { size: f.size } as Blob])),
      setMarker: async () => {},
      remove: async (spec) => {
        delete saved[spec.hub.repo];
        writeSaved(saved);
      },
      download: async (spec, signal, onProgress) => {
        const total = spec.files.reduce((s, f) => s + f.size, 0);
        let done = sum(saved[spec.hub.repo] ?? {});
        while (done < total) {
          if (signal.aborted) {
            saved[spec.hub.repo] = entriesFor(spec, done, false);
            writeSaved(saved);
            throw new DOMException("The download was cancelled.", "AbortError");
          }
          await sleep(100);
          done = Math.min(total, done + RATE / 10);
          let at = 0;
          const file = spec.files.find((f) => (at += f.size) >= done) ?? spec.files[spec.files.length - 1];
          onProgress({ path: file.path, host: "huggingface.co", done, total, bytesPerSecond: RATE });
        }
        saved[spec.hub.repo] = entriesFor(spec, total, true);
        writeSaved(saved);
      },
    },
    fetch: async () => new Response(null, { status: 404 }),
    watchResources: () => {},
  };
}
