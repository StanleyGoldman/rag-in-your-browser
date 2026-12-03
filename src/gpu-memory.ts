// The GPU memory the Lab is using, for the gauge in stage 1. WebGPU tells a
// page nothing about the GPU's memory, total or free (it would help sites
// fingerprint the GPU), so the Lab counts its own: both models run on the one
// device the Lab opens (lab.ts), and ONNX Runtime makes every buffer it needs
// with that device's createBuffer. watchBuffers wraps createBuffer to count
// each buffer's bytes until it's destroyed. ONNX Runtime's glue can also just
// drop a buffer without destroying it; the GPU keeps that memory until the
// browser collects the buffer, so a FinalizationRegistry stops counting it
// then.
//
// Each buffer counts under the model loading when it was made (the Lab loads
// one at a time), or under the working space a run needs when none is (the KV
// cache, scratch for each step). ONNX Runtime keeps freed buffers in a pool and
// hands them out again, so the split is a sketch; the total is the count.

/** What a buffer was made for: the model loading then, or the working space. */
export type Part = "generator" | "embedder" | "working";
export const PARTS: readonly Part[] = ["generator", "embedder", "working"];

export type GpuMeter = {
  /** The live bytes under each part. */
  readonly bytes: Record<Part, number>;
  /** The most bytes live at once since the page opened. */
  readonly peak: number;
  total(): number;
  /** Counts a new buffer of `size` bytes, under what's loading now. Returns the call that stops counting it (once). */
  made(size: number): () => void;
};

/** A meter: `loading` says which model is loading now, if any; `changed` runs after every count. */
export function gpuMeter(loading: () => "generator" | "embedder" | null, changed: () => void = () => {}): GpuMeter {
  const bytes: Record<Part, number> = { generator: 0, embedder: 0, working: 0 };
  let peak = 0;
  const total = () => PARTS.reduce((s, p) => s + bytes[p], 0);
  return {
    bytes,
    get peak() {
      return peak;
    },
    total,
    made(size) {
      const part: Part = loading() ?? "working";
      bytes[part] += size;
      peak = Math.max(peak, total());
      changed();
      let live = true;
      return () => {
        if (!live) return;
        live = false;
        bytes[part] -= size;
        changed();
      };
    },
  };
}

type Buffer = { size?: number; destroy?: () => void };
type Device = { createBuffer?: (descriptor: { size: number }) => Buffer };

/** Wraps `device`'s createBuffer to count every buffer on `meter`. False if it has none (the tests' fake device). */
export function watchBuffers(device: unknown, meter: GpuMeter): boolean {
  const d = device as Device | null;
  if (typeof d?.createBuffer !== "function") return false;
  const make = d.createBuffer.bind(d);
  const collected = typeof FinalizationRegistry === "function" ? new FinalizationRegistry<() => void>((free) => free()) : null;
  d.createBuffer = (descriptor) => {
    const buffer = make(descriptor);
    const free = meter.made(Number(buffer.size ?? descriptor.size) || 0);
    const token = {};
    collected?.register(buffer as object, free, token);
    const destroy = buffer.destroy?.bind(buffer);
    if (destroy) {
      buffer.destroy = () => {
        free();
        collected?.unregister(token);
        destroy();
      };
    }
    return buffer;
  };
  return true;
}

/** The gauge's full width in bytes: room past the generator's need, and past what's in use. */
export function gaugeScale(total: number, need: number): number {
  return Math.max(need * 1.25, total * 1.1, 1);
}
