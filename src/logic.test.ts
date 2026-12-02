import { expect, test } from "vitest";
import { buildMessages, checkFolder, CHUNK_DEFAULTS, chunkText, cosine, EMBEDDER, folderFiles, formatBytes, formatScore, GENERATOR, isTextFile, modelPath, rank, rows, splitParagraphs, SYSTEM_PROMPT, tokensPerSecond } from "./logic";
import { SAMPLE } from "./sample";

test("splitParagraphs splits on blank lines, trims, and drops empty paragraphs", () => {
  expect(splitParagraphs("one\nstill one\n\ntwo\r\n  \r\nthree\n\n\n\n")).toEqual(["one\nstill one", "two", "three"]);
  expect(splitParagraphs("  \n\n ")).toEqual([]);
});

test("chunkText keeps a short paragraph whole, as written", () => {
  expect(chunkText("one two\nthree\n\nfour", { size: 3, overlap: 1 })).toEqual([
    { index: 0, paragraph: 0, text: "one two\nthree", words: 3 },
    { index: 1, paragraph: 1, text: "four", words: 1 },
  ]);
});

test("chunkText splits a long paragraph into overlapping windows, the last ending on its last word", () => {
  const got = chunkText("a b c d e f g\n\nx", { size: 4, overlap: 2 });
  expect(got.map((c) => [c.paragraph, c.text])).toEqual([
    [0, "a b c d"],
    [0, "c d e f"],
    [0, "e f g"],
    [1, "x"],
  ]);
  expect(got.map((c) => c.index)).toEqual([0, 1, 2, 3]);
});

test("chunkText with no overlap tiles the words, and clamps an overlap as big as the size", () => {
  expect(chunkText("a b c d e", { size: 2, overlap: 0 }).map((c) => c.text)).toEqual(["a b", "c d", "e"]);
  expect(chunkText("a b c", { size: 2, overlap: 5 }).map((c) => c.text)).toEqual(["a b", "b c"]);
  expect(chunkText("  \n\n ", CHUNK_DEFAULTS)).toEqual([]);
});

test("the sample is one chunk per paragraph by default, with the boathouse in paragraph 4 alone", () => {
  const chunks = chunkText(SAMPLE, CHUNK_DEFAULTS);
  expect(chunks).toHaveLength(splitParagraphs(SAMPLE).length);
  expect(chunks.filter((c) => /boathouse|hurricane/.test(c.text)).map((c) => c.paragraph)).toEqual([3]);
});

test("cosine is 1 for the same direction, 0 at right angles, -1 opposite, and 0 against all zeros", () => {
  expect(cosine([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
  expect(cosine([1, 0], [0, 5])).toBe(0);
  expect(cosine([1, 1], [-1, -1])).toBeCloseTo(-1);
  expect(cosine([3, 4], [4, 3])).toBeCloseTo(24 / 25);
  expect(cosine([0, 0], [1, 1])).toBe(0);
  expect(() => cosine([1], [1, 2])).toThrow(/different lengths/);
});

test("rank scores every chunk against the question, best first, earlier first on a tie", () => {
  const chunks = chunkText("north\n\neast\n\nnorth again\n\nsouth", CHUNK_DEFAULTS);
  const ranked = rank(chunks, [[0, 1], [1, 0], [0, 2], [0, -1]], [0, 1]);
  expect(ranked.map((r) => [r.index, r.score])).toEqual([
    [0, 1],
    [2, 1],
    [1, 0],
    [3, -1],
  ]);
  expect(() => rank(chunks, [[1, 0]], [1, 0])).toThrow(/4 chunks but 1 vectors/);
});

test("rows splits a flat tensor into its rows", () => {
  expect(rows(new Float32Array([1, 2, 3, 4, 5, 6]), 3).map((r) => [...r])).toEqual([
    [1, 2, 3],
    [4, 5, 6],
  ]);
  expect(() => rows(new Float32Array(5), 3)).toThrow();
});

test("formatScore and isTextFile", () => {
  expect(formatScore(0.61234)).toBe("0.612");
  expect(isTextFile("notes.MD")).toBe(true);
  expect(isTextFile("a.txt")).toBe(true);
  expect(isTextFile("a.pdf")).toBe(false);
});

test("buildMessages puts the paragraphs, then the question, in one user message", () => {
  expect(buildMessages(["A.", "B."], " Why? ")).toEqual([
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: "Context:\n\nA.\n\nB.\n\nQuestion: Why?" },
  ]);
});

test("folderFiles keys each file by its path with the top folder stripped", () => {
  const got = folderFiles([
    { path: "qwen3-0.6b/config.json", file: "c" },
    { path: "qwen3-0.6b/onnx/model_q4f16.onnx", file: "m" },
  ]);
  expect(got?.folder).toBe("qwen3-0.6b");
  expect([...(got?.files ?? [])]).toEqual([
    ["config.json", "c"],
    ["onnx/model_q4f16.onnx", "m"],
  ]);
  expect(folderFiles([])).toBeNull();
});

test("modelPath maps the URLs Transformers.js asks for to paths in the folder", () => {
  expect(modelPath("/models/qwen3-0.6b/onnx/model_q4f16.onnx", "/models/", "qwen3-0.6b")).toBe("onnx/model_q4f16.onnx");
  expect(modelPath("https://example.test/models/qwen3-0.6b/config.json", "/models/", "qwen3-0.6b")).toBe("config.json");
  expect(modelPath("/models/my%20model/config.json", "/models", "my model")).toBe("config.json");
  expect(modelPath("my model/onnx/model.onnx", "/models/", "my model")).toBe("onnx/model.onnx");
  expect(modelPath("/models/other/config.json", "/models/", "qwen3-0.6b")).toBeNull();
  expect(modelPath("https://huggingface.co/x/resolve/main/config.json", "/models/", "qwen3-0.6b")).toBeNull();
});

test("formatBytes and tokensPerSecond", () => {
  expect(formatBytes(912)).toBe("912 B");
  expect(formatBytes(569789750)).toBe("569.8 MB");
  expect(tokensPerSecond(128, 4000)).toBe(32);
  expect(tokensPerSecond(5, 0)).toBe(0);
});

test("checkFolder lists each needed file with its size and says what was picked instead", () => {
  const sized = (paths: string[]) => new Map(paths.map((p, i) => [p, { size: i + 1 }]));
  const all = ["config.json", "generation_config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model_q4f16.onnx", "vocab.json"];
  const good = checkFolder(GENERATOR, "qwen3-0.6b", sized(all), EMBEDDER);
  expect(good.ok).toBe(true);
  expect(good.hint).toBeNull();
  expect(good.checks.map((c) => [c.path, c.size])).toEqual([
    ["config.json", 1],
    ["generation_config.json", 2],
    ["tokenizer.json", 3],
    ["tokenizer_config.json", 4],
    ["onnx/model_q4f16.onnx", 5],
  ]);

  const onnx = checkFolder(GENERATOR, "onnx", sized(["model_q4f16.onnx"]));
  expect(onnx.ok).toBe(false);
  expect(onnx.hint).toMatch(/inside the model folder/);
  expect(checkFolder(EMBEDDER, "onnx", sized(["model.onnx"])).hint).toMatch(/inside the model folder/);

  const parent = checkFolder(GENERATOR, "Downloads", sized(all.map((p) => `qwen3-0.6b/${p}`)));
  expect(parent.hint).toBe(`The model is in "Downloads/qwen3-0.6b". Pick that folder instead of "Downloads".`);

  const partial = checkFolder(GENERATOR, "qwen3-0.6b", sized(["config.json", "tokenizer.json"]));
  expect(partial.checks.find((c) => c.path === "onnx/model_q4f16.onnx")?.size).toBeNull();
  expect(partial.hint).toMatch(/files are missing/);

  expect(checkFolder(GENERATOR, "Pictures", sized(["a.jpg"])).hint).toMatch(/doesn't look like the model folder.*"qwen3-0.6b"/);
});

test("checkFolder says when the other model's folder was picked", () => {
  const sized = (paths: string[]) => new Map(paths.map((p) => [p, { size: 1 }]));
  const minilm = sized(EMBEDDER.files.map((f) => f.path));
  expect(checkFolder(EMBEDDER, "all-minilm-l6-v2", minilm, GENERATOR).ok).toBe(true);
  expect(checkFolder(GENERATOR, "all-minilm-l6-v2", minilm, EMBEDDER).hint).toBe(`That's the folder for the embedder (step 2b). For the generator, pick "qwen3-0.6b".`);
  const qwen = sized(GENERATOR.files.map((f) => f.path));
  expect(checkFolder(EMBEDDER, "qwen3-0.6b", qwen, GENERATOR).hint).toBe(`That's the folder for the generator (step 2a). For the embedder, pick "all-minilm-l6-v2".`);
});
