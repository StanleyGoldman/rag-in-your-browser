import { expect, test } from "vitest";
import { gaugeScale, gpuMeter, watchBuffers } from "./gpu-memory";

type Kind = "generator" | "embedder";

/** A device whose createBuffer gives back a buffer of the asked size, and counts destroys. */
function fakeDevice() {
  const destroyed: number[] = [];
  return {
    destroyed,
    createBuffer: (d: { size: number }) => ({ size: d.size, destroy: () => void destroyed.push(d.size) }),
  };
}

test("gpuMeter counts each buffer under the model loading when it was made, else the working space", () => {
  let loading: Kind | null = "generator";
  const m = gpuMeter(() => loading);
  m.made(600);
  loading = "embedder";
  m.made(90);
  loading = null;
  const work = m.made(200);
  expect(m.bytes).toEqual({ generator: 600, embedder: 90, working: 200 });
  expect(m.total()).toBe(890);
  work();
  work(); // a second free changes nothing
  expect(m.bytes.working).toBe(0);
  expect(m.total()).toBe(690);
  expect(m.peak).toBe(890);
});

test("gpuMeter tells its listener after every count and every free", () => {
  let calls = 0;
  const m = gpuMeter(() => null, () => calls++);
  const free = m.made(10);
  free();
  expect(calls).toBe(2);
});

test("watchBuffers counts a buffer from createBuffer until destroy, and still destroys it", () => {
  const device = fakeDevice();
  const m = gpuMeter(() => "embedder");
  expect(watchBuffers(device, m)).toBe(true);
  const b = device.createBuffer({ size: 4096 });
  expect(m.bytes.embedder).toBe(4096);
  b.destroy();
  expect(m.bytes.embedder).toBe(0);
  expect(device.destroyed).toEqual([4096]);
});

test("watchBuffers leaves a device without createBuffer alone", () => {
  const m = gpuMeter(() => null);
  expect(watchBuffers({}, m)).toBe(false);
  expect(watchBuffers(null, m)).toBe(false);
});

test("gaugeScale leaves room past the generator's need, and past what's in use", () => {
  expect(gaugeScale(0, 1e9)).toBe(1.25e9);
  expect(gaugeScale(2e9, 1e9)).toBeCloseTo(2.2e9);
  expect(gaugeScale(0, 0)).toBe(1);
});
