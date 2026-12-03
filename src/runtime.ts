// What the Lab needs from the browser and the network, behind one seam so
// tests can mount the Lab without a GPU (src/lab.test.ts passes a fake):
// WebGPU, the two model pipelines (Transformers.js on ONNX Runtime), the
// browser's private file system storage for downloaded models (store.ts) and
// fetches to Hugging Face. The real page passes realRuntime().

import { env, pipeline, TextStreamer, type FeatureExtractionPipeline, type Message, type TextGenerationPipeline } from "@huggingface/transformers";
import type { GPU } from "./gpu";
import { rows, type ModelSpec } from "./logic";
import { download, listStored, removeStored, setMarker, storeAvailable, storedFiles, type DownloadProgress } from "./store";

/** A model file's load progress, as Transformers.js reports it. */
export type LoadProgress = { status: string; file?: string; loaded?: number; total?: number };

/** The generator, as the Lab uses it: thinking off, greedy, at most 256 new tokens. */
export type Generator = {
  /** The prompt text the model reads for these messages, from its chat template. */
  promptText(messages: Message[]): string;
  /** How many tokens a prompt text is. */
  countTokens(text: string): number;
  /** Write the answer: `text` gets each piece as it's decoded, `token` fires once per token. */
  generate(messages: Message[], on: { text(piece: string): void; token(): void }): Promise<void>;
  dispose(): Promise<void>;
};

/** The embedder: one normalized, mean-pooled vector per text. */
export type Embedder = {
  embed(texts: string[]): Promise<Float32Array[]>;
  dispose(): Promise<void>;
};

/** Transformers.js's settings, as the Lab sets them before loading a model. */
export type Settings = {
  /** ONNX Runtime's WebAssembly and its factory, by URL. */
  wasmPaths: { wasm: string; mjs: string };
  useWasmCache: boolean;
  allowRemoteModels: boolean;
  allowLocalModels: boolean;
  useBrowserCache: boolean;
  localModelPath: string;
  /** Every fetch Transformers.js makes goes through this. */
  fetch: (input: string | URL, init?: RequestInit) => Promise<Response>;
};

/** The downloaded models' storage: store.ts's functions. */
export type Store = {
  available(): boolean;
  list(spec: ModelSpec): Promise<Map<string, number>>;
  files(spec: ModelSpec): Promise<Map<string, Blob>>;
  setMarker(spec: ModelSpec, name: string, content: string | null): Promise<void>;
  remove(spec: ModelSpec): Promise<void>;
  download(spec: ModelSpec, signal: AbortSignal, onProgress: (p: DownloadProgress) => void): Promise<void>;
};

export type Runtime = {
  /** navigator.gpu, if the browser has WebGPU. */
  gpu: GPU | undefined;
  /** navigator.deviceMemory in GB (Chrome only). */
  deviceMemory: number | undefined;
  storageEstimate(): Promise<{ usage?: number; quota?: number }>;
  configure(settings: Settings): void;
  loadGenerator(name: string, device: unknown, onProgress: (p: LoadProgress) => void): Promise<Generator>;
  loadEmbedder(name: string, device: unknown, onProgress: (p: LoadProgress) => void): Promise<Embedder>;
  store: Store;
  /** The network, for what Transformers.js asks for that isn't a model file. */
  fetch(input: string | URL, init?: RequestInit): Promise<Response>;
  /** Calls `seen` with each resource the page loads from now on (ONNX Runtime's files among them) and its size. */
  watchResources(seen: (url: string, bytes: number) => void): void;
};

/** The same options the pipeline passes when it applies the chat template itself. */
const TEMPLATE = { enable_thinking: false };

function generatorFrom(gen: TextGenerationPipeline): Generator {
  return {
    promptText: (messages) => gen.tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true, ...TEMPLATE }) as string,
    countTokens: (text) => gen.tokenizer.encode(text, { add_special_tokens: false }).length,
    async generate(messages, on) {
      const streamer = new TextStreamer(gen.tokenizer, { skip_prompt: true, skip_special_tokens: true, callback_function: on.text, token_callback_function: on.token });
      await gen(messages, { max_new_tokens: 256, do_sample: false, streamer, tokenizer_encode_kwargs: TEMPLATE });
    },
    dispose: () => gen.dispose(),
  };
}

function embedderFrom(emb: FeatureExtractionPipeline): Embedder {
  return {
    async embed(texts) {
      const t = await emb(texts, { pooling: "mean", normalize: true });
      return rows(t.data as Float32Array, t.dims[t.dims.length - 1]); // the embedder outputs fp32
    },
    dispose: () => emb.dispose(),
  };
}

/** The real browser and Transformers.js. */
export function realRuntime(): Runtime {
  const nav = navigator as Navigator & { gpu?: GPU; deviceMemory?: number };
  // Both models get the Lab's device: ORT's own pick could be a GPU without shader-f16.
  const sessionOptions = (device: unknown) => ({ executionProviders: [{ name: "webgpu" as const, device }] });
  return {
    gpu: nav.gpu,
    deviceMemory: nav.deviceMemory,
    storageEstimate: () => navigator.storage.estimate(),
    configure(s) {
      env.backends.onnx.wasm!.wasmPaths = s.wasmPaths;
      env.useWasmCache = s.useWasmCache;
      env.allowRemoteModels = s.allowRemoteModels;
      env.allowLocalModels = s.allowLocalModels;
      env.useBrowserCache = s.useBrowserCache;
      env.localModelPath = s.localModelPath;
      env.fetch = (input, init) => s.fetch(typeof input === "string" ? input : input.href, init);
    },
    loadGenerator: async (name, device, progress_callback) =>
      generatorFrom(await pipeline("text-generation", name, { device: "webgpu", dtype: "q4f16", session_options: sessionOptions(device), progress_callback })),
    loadEmbedder: async (name, device, progress_callback) =>
      embedderFrom(await pipeline("feature-extraction", name, { device: "webgpu", dtype: "fp32", session_options: sessionOptions(device), progress_callback })),
    store: { available: storeAvailable, list: listStored, files: storedFiles, setMarker, remove: removeStored, download },
    fetch: globalThis.fetch.bind(globalThis),
    watchResources(seen) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) seen(e.name, (e as PerformanceResourceTiming).encodedBodySize);
      }).observe({ type: "resource" });
    },
  };
}
