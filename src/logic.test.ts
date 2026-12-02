import { expect, test } from "vitest";
import { buildMessages, checkFolder, folderFiles, formatBytes, keywords, modelPath, retrieve, splitParagraphs, SYSTEM_PROMPT, tokensPerSecond } from "./logic";

test("splitParagraphs splits on blank lines, trims, and drops empty paragraphs", () => {
  expect(splitParagraphs("one\nstill one\n\ntwo\r\n  \r\nthree\n\n\n\n")).toEqual(["one\nstill one", "two", "three"]);
  expect(splitParagraphs("  \n\n ")).toEqual([]);
});

test("keywords lowercases, splits on anything but letters and digits, and drops words under 3 letters", () => {
  expect([...keywords("Who is the CEO of Acme? It's in 2024, at ACME.")]).toEqual(["who", "the", "ceo", "acme", "2024"]);
});

test("retrieve ranks by shared keywords, keeps earlier paragraphs first on a tie, and skips paragraphs with none", () => {
  const text = ["The cat sat.", "A dog ran to the park.", "The dog and the cat met in the park.", "Nothing here."].join("\n\n");
  const top = retrieve(text, "Where did the dog meet the cat?");
  expect(top.map((s) => [s.index, s.score])).toEqual([
    [2, 3], // the, dog, cat ("meet" isn't "met")
    [0, 2], // the, cat
    [1, 2], // the, dog
  ]);
  expect(retrieve(text, "xyzzy")).toEqual([]);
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
  const good = checkFolder("qwen3-0.6b", sized(all));
  expect(good.ok).toBe(true);
  expect(good.hint).toBeNull();
  expect(good.checks.map((c) => [c.path, c.size])).toEqual([
    ["config.json", 1],
    ["generation_config.json", 2],
    ["tokenizer.json", 3],
    ["tokenizer_config.json", 4],
    ["onnx/model_q4f16.onnx", 5],
  ]);

  const onnx = checkFolder("onnx", sized(["model_q4f16.onnx"]));
  expect(onnx.ok).toBe(false);
  expect(onnx.hint).toMatch(/inside the model folder/);

  const parent = checkFolder("Downloads", sized(all.map((p) => `qwen3-0.6b/${p}`)));
  expect(parent.hint).toBe(`The model is in "Downloads/qwen3-0.6b". Pick that folder instead of "Downloads".`);

  const partial = checkFolder("qwen3-0.6b", sized(["config.json", "tokenizer.json"]));
  expect(partial.checks.find((c) => c.path === "onnx/model_q4f16.onnx")?.size).toBeNull();
  expect(partial.hint).toMatch(/files are missing/);

  expect(checkFolder("Pictures", sized(["a.jpg"])).hint).toMatch(/doesn't look like the model folder/);
});
