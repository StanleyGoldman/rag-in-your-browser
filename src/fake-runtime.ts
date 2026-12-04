// A runtime for the tests (lab.test.ts, events.test.ts): no GPU, no network,
// no real storage. The tests mount the Lab on it and read only what mount()
// draws, fires and hands the runtime.
import type { Adapter } from "./gpu";
import { COMPLETE_MARKER, hubUrl, PART_SIZE, partPath, type ModelSpec } from "./logic";
import type { Generator, Runtime, Settings } from "./runtime";
import { TEST_GIST_API } from "./test-gists";

export const F16: Adapter = { features: new Set(["shader-f16"]), requestDevice: async () => ({}) };

/**
 * A GPU that fits, an empty store whose download fills it at once (fetching
 * one file from Hugging Face through `fetch`, as a real download would), and
 * models that load straight away, and the test gists from GitHub. The
 * generator writes "An answer." in three tokens; the embedder gives every text the same vector.
 */
export function fakeRuntime(over: Partial<Runtime> = {}) {
  const configured: Settings[] = [];
  const stored = new Map<ModelSpec, Map<string, number>>();
  const loaded: string[] = [];
  /** The model each load was for, as the Lab handed it over. */
  const loadedSpecs: ModelSpec[] = [];
  /** Every URL the runtime was asked to fetch. */
  const fetched: string[] = [];
  const generator: Generator = {
    // The messages as plain text, so a test can read what the prompt held.
    promptText: (messages) => messages.map((m) => m.content).join("\n\n"),
    countTokens: () => 0,
    generate: async (_messages, on) => {
      for (const piece of ["An", " answer", "."]) {
        on.token();
        on.text(piece);
      }
    },
    dispose: async () => {},
  };
  const runtime: Runtime = {
    gpu: { requestAdapter: async () => F16 },
    deviceMemory: undefined,
    userAgent: "",
    storageEstimate: async () => ({ usage: 0, quota: 10 * 2 ** 30 }),
    configure: (s) => void configured.push(s),
    loadGenerator: async (name, spec) => (loaded.push(name), loadedSpecs.push(spec), generator),
    loadEmbedder: async (name, spec) => (loaded.push(name), loadedSpecs.push(spec), { embed: async (ts) => ts.map(() => new Float32Array([1, 0, 0])), dispose: async () => {} }),
    store: {
      available: () => true,
      list: async (spec) => new Map(stored.get(spec)),
      files: async (spec) => new Map(spec.files.map((f) => [f.path, new Blob([])])),
      setMarker: async () => {},
      remove: async (spec) => void stored.delete(spec),
      // Stores every file as its parts, then the complete marker, as store.ts lays them out.
      download: async (spec, _signal, onProgress) => {
        await runtime.fetch(hubUrl(spec, spec.files[0].path));
        const entries = new Map<string, number>();
        for (const f of spec.files) for (let i = 0; i * PART_SIZE < f.size; i++) entries.set(partPath(f.path, i), Math.min(PART_SIZE, f.size - i * PART_SIZE));
        entries.set(COMPLETE_MARKER, 1);
        stored.set(spec, entries);
        onProgress({ path: spec.files[0].path, host: "huggingface.co", done: 1, total: 2, bytesPerSecond: 0 });
      },
    },
    // Answers for the test gists (test-gists.ts), as GitHub's API would; a 404 for anything else.
    fetch: async (input) => {
      fetched.push(String(input));
      const gist = TEST_GIST_API.get(String(input));
      return gist ? Response.json(gist) : new Response(null, { status: 404 });
    },
    watchResources: () => {},
    ...over,
  };
  return { runtime, configured, loaded, loadedSpecs, fetched, stored };
}
