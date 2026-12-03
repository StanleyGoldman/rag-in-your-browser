// The Hugging Face path's storage: each model's files in the browser's
// Origin Private File System (OPFS), a folder private to this site that the
// reader's file manager never shows. Layout, under the OPFS root:
//
//   models/<storeFolder>/<path>.part000, .part001, …   (PART_SIZE each)
//   models/<storeFolder>/complete.json                 (written last)
//   models/<storeFolder>/loading                       (only during a load)
//
// What to fetch, how to read what's stored and the labels are in logic.ts;
// this file only touches the browser's APIs.

import { COMPLETE_MARKER, hubUrl, joinParts, PART_SIZE, partPath, resumePlan, storeFolder, type ModelSpec } from "./logic";

const ROOT = "models";

/** Whether this browser can store the download: OPFS with writable files. */
export function storeAvailable(): boolean {
  return typeof navigator.storage?.getDirectory === "function" && typeof FileSystemFileHandle !== "undefined" && "createWritable" in FileSystemFileHandle.prototype;
}

async function modelDir(spec: ModelSpec, create: boolean): Promise<FileSystemDirectoryHandle | null> {
  try {
    const root = await navigator.storage.getDirectory();
    const models = await root.getDirectoryHandle(ROOT, { create });
    return await models.getDirectoryHandle(storeFolder(spec), { create });
  } catch (err) {
    if (!create && err instanceof DOMException && err.name === "NotFoundError") return null;
    throw err;
  }
}

/** Every entry under a folder, by its path inside it, with its handle. */
async function walk(dir: FileSystemDirectoryHandle, prefix = "", out = new Map<string, FileSystemFileHandle>()): Promise<Map<string, FileSystemFileHandle>> {
  for await (const [name, handle] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (handle.kind === "directory") await walk(handle as FileSystemDirectoryHandle, `${prefix}${name}/`, out);
    else out.set(`${prefix}${name}`, handle as FileSystemFileHandle);
  }
  return out;
}

/** What is stored for a model: each entry's size. Empty when there's no folder. */
export async function listStored(spec: ModelSpec): Promise<Map<string, number>> {
  const dir = await modelDir(spec, false);
  if (!dir) return new Map();
  const sizes = new Map<string, number>();
  for (const [path, handle] of await walk(dir)) sizes.set(path, (await handle.getFile()).size);
  return sizes;
}

/** The stored model as files for env.fetch: each file a Blob joining its parts, read from disk only when the model reads it. */
export async function storedFiles(spec: ModelSpec): Promise<Map<string, Blob>> {
  const dir = await modelDir(spec, false);
  if (!dir) throw new Error("Nothing is stored for this model.");
  const handles = await walk(dir);
  const sizes = new Map<string, number>();
  const files = new Map<string, File>();
  for (const [path, handle] of handles) {
    const f = await handle.getFile();
    files.set(path, f);
    sizes.set(path, f.size);
  }
  const { parts } = joinParts(sizes);
  const out = new Map<string, Blob>();
  for (const { path } of spec.files) out.set(path, new Blob((parts.get(path) ?? []).map((p) => files.get(p)!)));
  return out;
}

async function fileHandle(dir: FileSystemDirectoryHandle, path: string, create: boolean): Promise<FileSystemFileHandle> {
  const names = path.split("/");
  let d = dir;
  for (const name of names.slice(0, -1)) d = await d.getDirectoryHandle(name, { create });
  return d.getFileHandle(names[names.length - 1], { create });
}

async function removeFile(dir: FileSystemDirectoryHandle, path: string): Promise<void> {
  const names = path.split("/");
  let d = dir;
  try {
    for (const name of names.slice(0, -1)) d = await d.getDirectoryHandle(name);
    await d.removeEntry(names[names.length - 1]);
  } catch (err) {
    if (!(err instanceof DOMException && err.name === "NotFoundError")) throw err;
  }
}

/** Write or remove a marker file in the model's folder. */
export async function setMarker(spec: ModelSpec, name: string, content: string | null): Promise<void> {
  const dir = await modelDir(spec, content !== null);
  if (!dir) return;
  if (content === null) return removeFile(dir, name);
  const w = await (await fileHandle(dir, name, true)).createWritable();
  await w.write(content);
  await w.close();
}

/** Remove the model's whole folder; nothing else of the site's is touched. */
export async function removeStored(spec: ModelSpec): Promise<void> {
  const root = await navigator.storage.getDirectory();
  try {
    const models = await root.getDirectoryHandle(ROOT);
    await models.removeEntry(storeFolder(spec), { recursive: true });
  } catch (err) {
    if (!(err instanceof DOMException && err.name === "NotFoundError")) throw err;
  }
}

export type DownloadProgress = { path: string; host: string; done: number; total: number; bytesPerSecond: number };

/**
 * Download what the model still lacks from Hugging Face at its pinned
 * commit, one file and one part at a time, resuming each file at the last
 * whole part with a Range request. Cancel with `signal`: the part being
 * written is dropped, the finished parts stay. `complete.json` is written
 * last. No referrer and no credentials go with the requests.
 */
export async function download(spec: ModelSpec, signal: AbortSignal, onProgress: (p: DownloadProgress) => void): Promise<void> {
  const dir = (await modelDir(spec, true))!;
  const { sizes, parts } = joinParts(await listStored(spec));
  const plan = resumePlan(spec, sizes);
  const total = spec.files.reduce((s, f) => s + f.size, 0);
  let done = total - plan.reduce((s, p) => s + (p.size - p.from), 0);
  const started = performance.now();
  let fetched = 0;
  for (const step of plan) {
    let from = step.from;
    // A file that's too big to trust starts over: drop its parts.
    if (from === 0) for (const p of parts.get(step.path) ?? []) await removeFile(dir, p);
    const res = await fetch(hubUrl(spec, step.path), {
      signal,
      referrerPolicy: "no-referrer",
      credentials: "omit",
      cache: "no-store",
      headers: from > 0 ? { Range: `bytes=${from}-` } : {},
    });
    if (!(res.status === 200 || res.status === 206) || !res.body) throw new Error(`${step.path}: Hugging Face answered ${res.status} ${res.statusText}`.trim());
    const host = new URL(res.url).host;
    if (from > 0 && res.status === 200) {
      // The server ignored the Range: take the whole file again.
      for (const p of parts.get(step.path) ?? []) await removeFile(dir, p);
      done -= from;
      from = 0;
    }
    const reader = res.body.getReader();
    let index = Math.floor(from / PART_SIZE);
    let pos = from;
    let writer: FileSystemWritableFileStream | null = null;
    let inPart = 0;
    try {
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        let chunk = value;
        while (chunk.byteLength > 0) {
          if (!writer) {
            writer = await (await fileHandle(dir, partPath(step.path, index), true)).createWritable();
            inPart = 0;
          }
          const take = Math.min(chunk.byteLength, PART_SIZE - inPart);
          await writer.write(chunk.subarray(0, take));
          chunk = chunk.subarray(take);
          inPart += take;
          pos += take;
          done += take;
          fetched += take;
          if (inPart === PART_SIZE) {
            await writer.close();
            writer = null;
            index++;
          }
        }
        onProgress({ path: step.path, host, done, total, bytesPerSecond: fetched / ((performance.now() - started) / 1000) });
      }
      if (writer) await writer.close();
      writer = null;
    } catch (err) {
      // A part cut short isn't kept: abort() throws away what it wrote.
      if (writer) await writer.abort().catch(() => {});
      throw err;
    }
    if (pos !== step.size) throw new Error(`${step.path}: got ${pos} bytes, expected ${step.size}`);
  }
  await setMarker(spec, COMPLETE_MARKER, JSON.stringify({ repo: spec.hub.repo, revision: spec.hub.revision, files: spec.files.map(({ path, size }) => ({ path, size })) }));
}
