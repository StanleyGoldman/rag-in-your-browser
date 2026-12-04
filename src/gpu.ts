// Picking the WebGPU adapter both models run on. The q4f16 generator needs
// `shader-f16`. Left to itself, ONNX Runtime opens a device on the
// high-performance adapter, which on a laptop with two GPUs can be one
// without it (legion's NVIDIA on Mesa, stanprogram's docs/research/in-browser-rag.md):
// the session loads, then the first run fails with "Program Gather requires
// f16 but the device does not support it". So the Lab asks for both kinds
// itself, opens a device on the first that fits, and hands ORT that device.
// (ORT 1.31's WebGPU build ignores env.webgpu.adapter; it takes a device as
// an execution-provider option.) A fallback adapter (a CPU rasterizer such
// as llvmpipe) claims shader-f16 too, but would be far too slow, so it
// never counts.

/** The parts of WebGPU's GPUAdapter the Lab reads. */
export type Adapter = {
  features: ReadonlySet<string>;
  limits?: Record<string, number>;
  requestDevice?(descriptor: { requiredFeatures: string[]; requiredLimits: Record<string, number> }): Promise<unknown>;
  info?: { vendor?: string; architecture?: string; device?: string; description?: string };
  isFallbackAdapter?: boolean;
};

export type GPU = {
  requestAdapter(options?: { powerPreference?: "low-power" | "high-performance" }): Promise<Adapter | null>;
};

export type Pick =
  | { ok: true; adapter: Adapter; preference: "high-performance" | "low-power"; tried: string[] }
  | { ok: false; reason: "no-webgpu" | "no-adapter" | "no-f16"; tried: string[] };

/** The adapter's own fields, where it fills them in (Firefox leaves them blank), else what it is. */
export function describe(a: Adapter): string {
  const info = a.info ?? {};
  const named = [info.vendor, info.architecture, info.device, info.description].filter((s) => s && s.length > 0);
  const what = named.length > 0 ? named.join(" · ") : "an adapter with no name";
  const flags = [a.features.has("shader-f16") ? "shader-f16" : "no shader-f16"];
  if (a.isFallbackAdapter) flags.push("fallback (CPU)");
  return `${what} (${flags.join(", ")})`;
}

/** The first adapter, high-performance then low-power, that is a real GPU with shader-f16. */
export async function pickAdapter(gpu: GPU | undefined): Promise<Pick> {
  if (!gpu) return { ok: false, reason: "no-webgpu", tried: [] };
  const tried: string[] = [];
  let any = false;
  for (const preference of ["high-performance", "low-power"] as const) {
    let adapter: Adapter | null = null;
    try {
      adapter = await gpu.requestAdapter({ powerPreference: preference });
    } catch {
      adapter = null;
    }
    if (!adapter) {
      tried.push(`${preference}: none`);
      continue;
    }
    any = true;
    tried.push(`${preference}: ${describe(adapter)}`);
    if (!adapter.isFallbackAdapter && adapter.features.has("shader-f16")) {
      return { ok: true, adapter, preference, tried };
    }
  }
  return { ok: false, reason: any ? "no-f16" : "no-adapter", tried };
}

/** The limits a large model's buffers and kernels run into; the device gets the adapter's maximum for each. */
const LIMITS = [
  "maxBufferSize",
  "maxStorageBufferBindingSize",
  "maxComputeWorkgroupStorageSize",
  "maxComputeInvocationsPerWorkgroup",
  "maxComputeWorkgroupSizeX",
  "maxComputeWorkgroupSizeY",
  "maxComputeWorkgroupSizeZ",
  "maxComputeWorkgroupsPerDimension",
  "maxStorageBuffersPerShaderStage",
];

/** What to ask the adapter for: every feature it has (shader-f16 among them) and its highest limits. */
export function deviceDescriptor(a: Adapter): { requiredFeatures: string[]; requiredLimits: Record<string, number> } {
  const requiredLimits: Record<string, number> = {};
  for (const name of LIMITS) {
    const v = a.limits?.[name];
    if (typeof v === "number") requiredLimits[name] = v;
  }
  return { requiredFeatures: [...a.features], requiredLimits };
}
