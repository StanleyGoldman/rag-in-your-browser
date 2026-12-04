// The usage events: the Lab announces what happens as
// `rag-in-your-browser:usage` CustomEvents on window, and a host page decides
// what to do with them (the blog forwards them to Umami). The Lab never calls
// an analytics product itself. docs/events.md is the contract: renaming or
// removing an event, or one of its fields, breaks the hosts that read it.
//
// Every field is a count, a timing in ms, a boolean or a value from a fixed
// list. Nothing the reader typed or picked goes in: no question, document or
// chunk text, and no file or folder names. The types below allow nothing
// else, and events.test.ts checks it across a whole run.

import type { ChunkBy, ModelId, ModelKind } from "./logic";
import { VERSION } from "./version";

export const USAGE_EVENT = "rag-in-your-browser:usage";

export type Model = ModelKind;
/** Which model: a listed one's short name (docs/events.md lists them), or "other" for a model folder the reader picked that holds none of them. */
export type Choice = ModelId | "other";

/** Where a loaded model's files came from. */
export type LoadSource = "folder" | "storage" | "download";
/** The stage that failed. */
export type Stage = "gpu" | "load" | "download" | "embed" | "generate";

/** Each event's name and its fields, as docs/events.md lists them. */
export type Usage = {
  gpu: { ready: boolean; f16: boolean };
  "model-load": { model: Model; choice: Choice; source: LoadSource; ms: number };
  "download-start": { model: Model; choice: Choice; mb: number };
  "download-cancel": { model: Model; choice: Choice; mb: number };
  "download-done": { model: Model; choice: Choice; mb: number };
  "model-remove": { model: Model; choice: Choice };
  document: { source: "sample" | "paste" | "file" | "folder" | "gist"; files: number; chunks: number };
  chunking: { size: number; overlap: number; by: ChunkBy };
  retrieval: { topK: number };
  ask: { chunks: number; size: number; overlap: number; by: ChunkBy; topK: number };
  answer: { mode: "rag" | "alone"; firstTokenMs: number; tokPerSec: number };
  error: { stage: Stage };
};

/** Fires one usage event on window, its data stamped with the Lab's release. */
export function usage<N extends keyof Usage>(name: N, data: Usage[N]): void {
  window.dispatchEvent(new CustomEvent(USAGE_EVENT, { detail: { name, data: { ...data, version: VERSION } } }));
}

/** Whole megabytes (10^6 bytes, as the page shows sizes), rounded down. */
export const wholeMB = (bytes: number) => Math.floor(bytes / 1e6);
