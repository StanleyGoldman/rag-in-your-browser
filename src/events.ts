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

import { VERSION } from "./version";

export const USAGE_EVENT = "rag-in-your-browser:usage";

export type Model = "generator" | "embedder";

/** Where a loaded model's files came from. */
export type LoadSource = "folder" | "storage" | "download";
/** The stage that failed. */
export type Stage = "gpu" | "load" | "download" | "embed" | "generate";

/** Each event's name and its fields, as docs/events.md lists them. */
export type Usage = {
  gpu: { ready: boolean; f16: boolean };
  "model-load": { model: Model; source: LoadSource; ms: number };
  "download-start": { model: Model; mb: number };
  "download-cancel": { model: Model; mb: number };
  "download-done": { model: Model; mb: number };
  "model-remove": { model: Model };
  document: { source: "sample" | "paste" | "file" | "folder"; files: number; chunks: number };
  chunking: { size: number; overlap: number };
  ask: { chunks: number; size: number; overlap: number };
  answer: { mode: "rag" | "alone"; firstTokenMs: number; tokPerSec: number };
  error: { stage: Stage };
};

/** Fires one usage event on window, its data stamped with the Lab's release. */
export function usage<N extends keyof Usage>(name: N, data: Usage[N]): void {
  window.dispatchEvent(new CustomEvent(USAGE_EVENT, { detail: { name, data: { ...data, version: VERSION } } }));
}

/** Whole megabytes (10^6 bytes, as the page shows sizes), rounded down. */
export const wholeMB = (bytes: number) => Math.floor(bytes / 1e6);
