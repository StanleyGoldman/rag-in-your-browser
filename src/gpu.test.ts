import { expect, test } from "vitest";
import { describe as describeAdapter, deviceDescriptor, pickAdapter, type Adapter, type GPU } from "./gpu";

const adapter = (features: string[], extra: Partial<Adapter> = {}): Adapter => ({ features: new Set(features), ...extra });
const gpu = (byPreference: Record<string, Adapter | null>): GPU => ({
  requestAdapter: async (o) => byPreference[o?.powerPreference ?? "default"] ?? null,
});

test("no navigator.gpu, or no adapter at all, stops the Lab", async () => {
  expect(await pickAdapter(undefined)).toEqual({ ok: false, reason: "no-webgpu", tried: [] });
  expect((await pickAdapter(gpu({}))).ok).toBe(false);
  expect(await pickAdapter(gpu({}))).toMatchObject({ reason: "no-adapter" });
});

test("a high-performance adapter without shader-f16 gives way to a low-power one with it", async () => {
  const intel = adapter(["shader-f16"], { info: { vendor: "intel", architecture: "xe-lpg" } });
  const got = await pickAdapter(gpu({ "high-performance": adapter([]), "low-power": intel }));
  expect(got).toMatchObject({ ok: true, adapter: intel, preference: "low-power" });
  expect(got.tried).toEqual(["high-performance: an adapter with no name (no shader-f16)", "low-power: intel · xe-lpg (shader-f16)"]);
});

test("a fallback adapter never counts, even with shader-f16", async () => {
  const cpu = adapter(["shader-f16"], { isFallbackAdapter: true });
  expect(await pickAdapter(gpu({ "high-performance": cpu, "low-power": cpu }))).toMatchObject({ ok: false, reason: "no-f16" });
  expect(describeAdapter(cpu)).toBe("an adapter with no name (shader-f16, fallback (CPU))");
});

test("the device asks for every feature the adapter has and its highest limits", () => {
  const a = adapter(["shader-f16", "subgroups"], { limits: { maxBufferSize: 2 ** 31, maxStorageBufferBindingSize: 2 ** 30, maxTextureDimension2D: 8192 } });
  expect(deviceDescriptor(a)).toEqual({
    requiredFeatures: ["shader-f16", "subgroups"],
    requiredLimits: { maxBufferSize: 2 ** 31, maxStorageBufferBindingSize: 2 ** 30 },
  });
});
