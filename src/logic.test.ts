import { expect, test } from "vitest";
import { aloneReusable, modelResource, aloneSaved, buildAloneMessages, buildMessages, checkFolder, clampOverlap, fitBounds, pca, placeLabels, plotScale, project, CHUNK_DEFAULTS, chunkDocs, chunkInput, chunkPlace, chunkText, splitSections, commonFolder, mapAgreement, mapHeight, mapRanks, markWords, ordinal, questionWords, reliefStep, RELIEF_STEPS, cosine, freeName, EMBEDDER, folderFiles, formatBytes, gistFiles, gistId, gistProblem, gistQuestions, sampleFolder, gistApiUrl, SAMPLE_GISTS, formatScore, GENERATOR, isTextFile, joinParts, partPath, PART_SIZE, helpTab, hubOffer, memoryWarning, storageSummary, COMPLETE_MARKER, LOADING_MARKER, resumePlan, storedState, hubUrl, modelPath, modelSize, storeFolder, rank, rows, splitParagraphs, SYSTEM_PROMPT, tokensPerSecond } from "./logic";
import { GARDEN, SAMPLE } from "./test-gists";

test("splitParagraphs splits on blank lines, trims, and drops empty paragraphs", () => {
  expect(splitParagraphs("one\nstill one\n\ntwo\r\n  \r\nthree\n\n\n\n")).toEqual(["one\nstill one", "two", "three"]);
  expect(splitParagraphs("  \n\n ")).toEqual([]);
});

test("chunkText keeps a short paragraph whole, as written", () => {
  expect(chunkText("one two\nthree\n\nfour", { size: 3, overlap: 1 })).toEqual([
    { index: 0, source: "", paragraph: 0, heading: "", text: "one two\nthree", words: 3 },
    { index: 1, source: "", paragraph: 1, heading: "", text: "four", words: 1 },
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

test("the sample is one chunk per paragraph by default but the last, which is cut in two, with the boathouse in paragraph 4 alone", () => {
  const chunks = chunkText(SAMPLE, CHUNK_DEFAULTS);
  const last = splitParagraphs(SAMPLE).length - 1;
  expect(chunks.map((c) => c.paragraph)).toEqual([...Array(last).keys(), last, last]);
  // The two halves of the last paragraph share 30 words: the overlap has something to show.
  const [a, b] = chunks.slice(-2).map((c) => c.text.split(/\s+/));
  expect(a.slice(-CHUNK_DEFAULTS.overlap)).toEqual(b.slice(0, CHUNK_DEFAULTS.overlap));
  expect(chunks.filter((c) => /boathouse|hurricane/.test(c.text)).map((c) => c.paragraph)).toEqual([3]);
});

test("splitSections drops heading lines and gives each paragraph the headings it sits under", () => {
  const md = "Before any heading.\n\n# Wordle\n\nLead.\n\n## Reception\nPraised.\n\nSecond.\n\n### Awards ###\n\nWon.\n\n## History\n\nMade in 2021.";
  expect(splitSections(md)).toEqual([
    { heading: "", text: "Before any heading." },
    { heading: "Wordle", text: "Lead." },
    { heading: "Wordle › Reception", text: "Praised." },
    { heading: "Wordle › Reception", text: "Second." },
    { heading: "Wordle › Reception › Awards", text: "Won." },
    { heading: "Wordle › History", text: "Made in 2021." },
  ]);
});

test("splitSections skips a missing level, and isn't fooled by #tags or a # in a code fence", () => {
  expect(splitSections("## Deep\n\n#tag line\n\n```sh\n# not a heading\n\nstill code\n```\n\n#######  seven")).toEqual([
    { heading: "Deep", text: "#tag line" },
    { heading: "Deep", text: "```sh\n# not a heading\n\nstill code\n```" },
    { heading: "Deep", text: "#######  seven" },
  ]);
});

test("chunkText cut by heading keeps the words of the paragraph only, and chunkInput puts the headings first", () => {
  const got = chunkText("# Topic\n\na b c d e", { size: 3, overlap: 0, by: "heading" }, "t.md");
  expect(got.map((c) => [c.paragraph, c.heading, c.text, c.words])).toEqual([
    [0, "Topic", "a b c", 3],
    [0, "Topic", "d e", 2],
  ]);
  expect(chunkInput(got[1])).toBe("Topic\nd e");
  // Cut by paragraph, the heading is a chunk of its own and nothing carries it.
  const plain = chunkText("# Topic\n\na b c d e", { size: 3, overlap: 0 });
  expect(plain.map((c) => [c.heading, c.text])).toEqual([
    ["", "# Topic"],
    ["", "a b c"],
    ["", "d e"],
  ]);
  expect(chunkInput(plain[0])).toBe("# Topic");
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

test("buildMessages says so in the context when no chunk matched, rather than sending an empty Context block", () => {
  expect(buildMessages([], "Why?")[1]).toEqual({ role: "user", content: "Context:\n\n(no chunk matched the question)\n\nQuestion: Why?" });
});

test("buildAloneMessages sends the bare question: no system message, no context", () => {
  expect(buildAloneMessages(" When did the storm wreck the boat shed? ")).toEqual([{ role: "user", content: "When did the storm wreck the boat shed?" }]);
});

test("aloneReusable: the model alone's answer depends on the question only, so the same question reuses it", () => {
  expect(aloneReusable(null, "Why?")).toBe(false);
  expect(aloneReusable({ question: "Why?" }, " Why? ")).toBe(true);
  expect(aloneReusable({ question: "Why?" }, "Why not?")).toBe(false);
  expect(aloneReusable({ question: "Why?" }, "why?")).toBe(false);
});

test("aloneSaved says what the model alone skipped: retrieval and most of the prompt", () => {
  expect(aloneSaved({ retrievalMs: 24.6, ragPromptTokens: 412, alonePromptTokens: 21, ragFirstMs: 4500, aloneFirstMs: 640 })).toBe(
    "It skipped retrieval (embedding the question and ranking the chunks, 25 ms) and read 21 prompt tokens instead of 412, so its first token came 3.9 s sooner (0.6 s against 4.5 s).",
  );
  expect(aloneSaved({ retrievalMs: 3, ragPromptTokens: 300, alonePromptTokens: 20, ragFirstMs: 800, aloneFirstMs: 1100 })).toMatch(/so its first token came 0.3 s later \(1.1 s against 0.8 s\)\.$/);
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

test("modelResource keeps what the models load and drops the page's own files", () => {
  const ort = "https://lab.example.test/rag/ort/";
  expect(modelResource("https://lab.example.test/rag/ort/ort-wasm-simd-threaded.asyncify.wasm", ort, "/models/")).toBe(true);
  expect(modelResource("https://lab.example.test/models/qwen3-0.6b/config.json", ort, "/models/")).toBe(true);
  expect(modelResource("https://huggingface.co/x/resolve/abc/onnx/model.onnx", ort, "/models/")).toBe(true);
  expect(modelResource("https://lab.example.test/rag/fonts/IBMPlexMono-Regular-Latin1.woff2", ort, "/models/")).toBe(false);
  expect(modelResource("https://api.github.com/gists/abc", ort, "/models/")).toBe(false);
  expect(modelResource("https://gist.githubusercontent.com/u/abc/raw/x.txt", ort, "/models/")).toBe(false);
  expect(modelResource("not a url", ort, "/models/")).toBe(false);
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
  expect(checkFolder(GENERATOR, "all-minilm-l6-v2", minilm, EMBEDDER).hint).toBe(`That's the folder for the embedder (step 1a). For the generator, pick "qwen3-0.6b".`);
  const qwen = sized(GENERATOR.files.map((f) => f.path));
  expect(checkFolder(EMBEDDER, "qwen3-0.6b", qwen, GENERATOR).hint).toBe(`That's the folder for the generator (step 1b). For the embedder, pick "all-minilm-l6-v2".`);
});

test("pca finds the most spread-out direction first and says how much of the spread each axis keeps", () => {
  // Spread 2 along x, 0.5 along y, none along z: the axes are x then y, keeping 80% and 20%.
  const fit = pca([
    [-2, 0, 0],
    [2, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
  ]);
  expect(fit.explained[0]).toBeCloseTo(0.8, 6);
  expect(fit.explained[1]).toBeCloseTo(0.2, 6);
  const pts = fit.points.map(([x, y]) => [Number(x.toFixed(6)) + 0, Number(y.toFixed(6)) + 0]);
  expect(pts).toEqual([
    [-2, 0],
    [2, 0],
    [0, 1],
    [0, -1],
  ]);
});

test("project places a new vector on the chunks' map without changing it", () => {
  const fit = pca([
    [8, 0, 3],
    [12, 0, 3],
    [10, 1, 3],
    [10, -1, 3],
  ]);
  // The map is centred on the mean (10, 0, 3). z isn't on it, so a vector off in z lands where its x and y say.
  expect(project(fit, [11, -0.5, 7]).map((n) => Number(n.toFixed(6)) + 0)).toEqual([1, -0.5]);
});

test("pca of one vector, or of identical ones, puts them all at the centre and claims no spread", () => {
  expect(pca([[0.5, 0.5]])).toMatchObject({ explained: [0, 0], points: [[0, 0]] });
  expect(pca([[1, 2], [1, 2]])).toMatchObject({ explained: [0, 0], points: [[0, 0], [0, 0]] });
});

test("plotScale fits the points in the box at one scale for both axes, centred, with y up", () => {
  // Spans 4 by 2 into 80 by 80: x limits the scale to 20 per unit; the middle (1, 0) goes to the box's centre.
  const to = plotScale(
    [
      [-1, -1],
      [3, 1],
    ],
    { width: 100, height: 100, pad: 10 },
  );
  expect(to([1, 0])).toEqual([50, 50]);
  expect(to([3, 1])).toEqual([90, 30]);
  expect(to([-1, -1])).toEqual([10, 70]);
});

test("fitBounds shrinks a box that pokes past the edges to sit inside the margin, centred, and never enlarges one", () => {
  // 120 by 40 into 100 by 100 with a margin of 10: x limits the scale to 80 / 120; the middle goes to the centre.
  const f = fitBounds(
    [
      [-10, 20],
      [110, 60],
    ],
    { width: 100, height: 100, margin: 10 },
  );
  expect(f.k).toBeCloseTo(2 / 3);
  const at = ([x, y]: [number, number]) => [x * f.k + f.dx, y * f.k + f.dy];
  expect(at([-10, 20])[0]).toBeCloseTo(10);
  expect(at([110, 60])[0]).toBeCloseTo(90);
  expect(at([50, 40])).toEqual([50, 50]);
  // A box already inside keeps its size, centred.
  expect(
    fitBounds(
      [
        [30, 30],
        [50, 40],
      ],
      { width: 100, height: 100, margin: 10 },
    ),
  ).toEqual({ k: 1, dx: 10, dy: 15 });
});

test("plotScale puts a single point, or none, in the centre", () => {
  expect(plotScale([[5, 5]], { width: 100, height: 60, pad: 10 })([5, 5])).toEqual([50, 30]);
  expect(plotScale([], { width: 100, height: 60, pad: 10 })([0, 0])).toEqual([50, 30]);
});

test("clampOverlap keeps the overlap at most half the chunk size, and says when it lowered it", () => {
  expect(clampOverlap(120, 30)).toEqual({ overlap: 30, max: 60, lowered: false });
  expect(clampOverlap(20, 30)).toEqual({ overlap: 10, max: 10, lowered: true });
  expect(clampOverlap(10, 5)).toEqual({ overlap: 5, max: 5, lowered: false });
});

test("placeLabels puts each label up and to the right of its dot unless that hits an earlier label or the edge", () => {
  const box = { width: 200, height: 100 };
  const got = placeLabels(
    [
      { x: 50, y: 50, width: 40, height: 12 },
      { x: 52, y: 50, width: 40, height: 12 }, // on top of the first: its label goes below
      { x: 190, y: 50, width: 40, height: 12 }, // at the right edge: its label goes left
    ],
    box,
    { gap: 6 },
  );
  expect(got).toEqual([
    { x: 56, y: 44, anchor: "start" },
    { x: 58, y: 68, anchor: "start" },
    { x: 184, y: 44, anchor: "end" },
  ]);
});

// ---- the Hugging Face path ----

test("hubUrl names the file at the pinned commit on huggingface.co, never main", () => {
  expect(hubUrl(GENERATOR, "onnx/model_q4f16.onnx")).toBe("https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX/resolve/79346d370dfae34801d26993fda9ae2372900fd0/onnx/model_q4f16.onnx");
  expect(hubUrl(EMBEDDER, "config.json")).toBe("https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/config.json");
});

test("modelSize adds up the files' sizes at the pinned commit", () => {
  expect(modelSize(GENERATOR)).toBe(578_918_290);
  expect(modelSize(EMBEDDER)).toBe(91_100_283);
  expect(formatBytes(modelSize(GENERATOR))).toBe("578.9 MB");
});

test("storeFolder names the model and its short commit, so another revision gets its own folder", () => {
  expect(storeFolder(GENERATOR)).toBe("qwen3-0.6b@79346d3");
  expect(storeFolder(EMBEDDER)).toBe("all-minilm-l6-v2@751bff3");
});

const full = (spec: typeof GENERATOR) => new Map(spec.files.map((f) => [f.path, f.size]));

test("storedState: nothing stored is none", () => {
  expect(storedState(GENERATOR, new Map())).toEqual({ kind: "none" });
});

test("storedState: every file at its size plus the complete marker is complete", () => {
  const files = full(GENERATOR).set(COMPLETE_MARKER, 40);
  expect(storedState(GENERATOR, files)).toEqual({ kind: "complete", total: 578_918_290, crashed: false });
});

test("storedState: a loading marker left behind on a complete model means the last load never finished", () => {
  const files = full(EMBEDDER).set(COMPLETE_MARKER, 40).set(LOADING_MARKER, 0);
  expect(storedState(EMBEDDER, files)).toEqual({ kind: "complete", total: 91_100_283, crashed: true });
});

test("storedState: without the complete marker, or with a file cut short, it's partial and counts the bytes that are usable", () => {
  expect(storedState(EMBEDDER, full(EMBEDDER))).toEqual({ kind: "partial", have: 91_100_283, total: 91_100_283 });
  const cut = full(EMBEDDER).set("onnx/model.onnx", 1_000_000).set(COMPLETE_MARKER, 40);
  cut.delete("tokenizer.json");
  expect(storedState(EMBEDDER, cut)).toEqual({ kind: "partial", have: 650 + 366 + 1_000_000, total: 91_100_283 });
});

test("storedState: a file bigger than it should be counts for nothing", () => {
  const files = new Map([["config.json", 5000]]);
  expect(storedState(EMBEDDER, files)).toEqual({ kind: "partial", have: 0, total: 91_100_283 });
});

test("resumePlan skips whole files, resumes a short one where it stopped, and restarts one that's too big", () => {
  const files = new Map([
    ["config.json", 650],
    ["tokenizer.json", 9999999],
    ["onnx/model.onnx", 1_000_000],
  ]);
  expect(resumePlan(EMBEDDER, files)).toEqual([
    { path: "tokenizer.json", from: 0, size: 711_661 },
    { path: "tokenizer_config.json", from: 0, size: 366 },
    { path: "onnx/model.onnx", from: 1_000_000, size: 90_387_606 },
  ]);
  expect(resumePlan(EMBEDDER, full(EMBEDDER))).toEqual([]);
});

test("hubOffer: nothing stored offers the download with the size, and no Remove", () => {
  expect(hubOffer({ kind: "none" })).toEqual({ action: "download", label: "Download · 578.9 MB", remove: null, note: null });
});

test("hubOffer: an unfinished download offers Resume with what's here, and Remove", () => {
  expect(hubOffer({ kind: "partial", have: 312_000_000, total: 578_918_290 })).toEqual({
    action: "resume",
    label: "Resume · 312.0 of 578.9 MB",
    remove: "Remove",
    note: "An unfinished download is in this browser: 312.0 of 578.9 MB.",
  });
});

test("hubOffer: a complete model loads from this browser with no download, and says when the last load died", () => {
  expect(hubOffer({ kind: "complete", total: 91_100_283, crashed: false })).toEqual({ action: "load", label: "Load · 91.1 MB", remove: "Remove", note: null });
  expect(hubOffer({ kind: "complete", total: 91_100_283, crashed: true }).note).toBe("The last load from this browser didn't finish: the tab may have run out of memory and been closed. Try again, or remove the model.");
});

test("hubOffer takes the size from the model when nothing is stored", () => {
  expect(hubOffer({ kind: "none" }, EMBEDDER).label).toBe("Download · 91.1 MB");
});

test("storageSummary gives what the site stores and what it may use, or says the browser won't tell", () => {
  expect(storageSummary({ usage: 670_018_573, quota: 48_000_000_000 })).toBe("This site stores 670.0 MB in this browser, of 48.0 GB it may use.");
  expect(storageSummary({ usage: 0, quota: 48_000_000_000 })).toBe("This site stores nothing in this browser (it may use up to 48.0 GB).");
  expect(storageSummary({})).toBe("This browser doesn't say how much the site stores.");
});

test("memoryWarning warns below 4 GB of device memory, and stays quiet when the browser doesn't say", () => {
  expect(memoryWarning(2)).toBe("This device reports 2 GB of memory. The download may finish but the load fail: the generator needs about 1 GB free for the GPU.");
  expect(memoryWarning(4)).toBeNull();
  expect(memoryWarning(undefined)).toBeNull();
});

test("partPath numbers a file's parts from 000", () => {
  expect(partPath("onnx/model.onnx", 0)).toBe("onnx/model.onnx.part000");
  expect(partPath("config.json", 12)).toBe("config.json.part012");
});

test("joinParts gives each file's size from its parts in a row, stops at a gap, and keeps the markers", () => {
  const entries = new Map([
    ["onnx/model.onnx.part000", PART_SIZE],
    ["onnx/model.onnx.part001", PART_SIZE],
    ["onnx/model.onnx.part003", PART_SIZE],
    ["config.json.part000", 650],
    [COMPLETE_MARKER, 40],
    ["stray.txt", 9],
  ]);
  expect(joinParts(entries)).toEqual({
    sizes: new Map([
      ["onnx/model.onnx", 2 * PART_SIZE],
      ["config.json", 650],
      [COMPLETE_MARKER, 40],
    ]),
    parts: new Map([
      ["onnx/model.onnx", ["onnx/model.onnx.part000", "onnx/model.onnx.part001"]],
      ["config.json", ["config.json.part000"]],
    ]),
  });
});

test("resumePlan on joined parts resumes at a part boundary", () => {
  const { sizes } = joinParts(new Map([["onnx/model.onnx.part000", PART_SIZE]]));
  expect(resumePlan(EMBEDDER, sizes).at(-1)).toEqual({ path: "onnx/model.onnx", from: PART_SIZE, size: 90_387_606 });
});

test("chunkDocs numbers chunks across files, each naming its file, with paragraphs counted per file", () => {
  const got = chunkDocs(
    [
      { name: "a.md", text: "one\n\ntwo" },
      { name: "b/c.txt", text: "three" },
    ],
    CHUNK_DEFAULTS,
  );
  expect(got.map((c) => [c.index, c.source, c.paragraph, c.text])).toEqual([
    [0, "a.md", 0, "one"],
    [1, "a.md", 1, "two"],
    [2, "b/c.txt", 0, "three"],
  ]);
  expect(chunkPlace(got[2])).toBe("b/c.txt ¶1");
});

test("freeName keeps a free name and numbers a taken one before its extension", () => {
  expect(freeName("a.md", ["b.md"])).toBe("a.md");
  expect(freeName("a.md", ["a.md", "a-2.md"])).toBe("a-3.md");
  expect(freeName("notes.v2/readme", ["notes.v2/readme"])).toBe("notes.v2/readme-2");
  expect(freeName("dir/.env", ["dir/.env"])).toBe("dir/.env-2");
});

test("the several-file sample keeps the water shut-off in one file and the untended-plot rule in another", () => {
  const where = (re: RegExp) => chunkDocs(GARDEN, CHUNK_DEFAULTS).filter((c) => re.test(c.text)).map((c) => c.source);
  expect(where(/November 1/)).toEqual(["alder-street-garden/notes/calendar.md"]);
  expect(where(/untended/)).toEqual(["alder-street-garden/rules.md"]);
});

test("commonFolder is the folder every name shares, or none", () => {
  expect(commonFolder(["docs/a.md", "docs/b/c.md"])).toBe("docs/");
  expect(commonFolder(["docs/b/a.md", "docs/b/c.md"])).toBe("docs/b/");
  expect(commonFolder(["docs/a.md", "doc/b.md"])).toBe("");
  expect(commonFolder(["a.md", "b.md"])).toBe("");
  expect(commonFolder([])).toBe("");
});

test("mapRanks orders the chunks by distance from the question on the map, ties in chunk order", () => {
  expect(mapRanks([[3, 0], [1, 0], [0, 2], [-1, 0]], [0, 0])).toEqual([4, 1, 3, 2]);
  expect(mapRanks([], [0, 0])).toEqual([]);
});

test("ordinal says 1st, 2nd, 3rd, 4th, and 11th to 13th with th", () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
});

test("mapAgreement: within one place the map agrees; else how far it moves the chunk", () => {
  expect(mapAgreement(1, 2)).toEqual({ agrees: true, text: "the map agrees" });
  expect(mapAgreement(3, 3)).toEqual({ agrees: true, text: "the map agrees" });
  expect(mapAgreement(1, 5)).toEqual({ agrees: false, text: "the map puts it 4 places further" });
  expect(mapAgreement(9, 2)).toEqual({ agrees: false, text: "the map puts it 7 places closer" });
});

test("questionWords keeps the question's telling words once each, lower case", () => {
  expect(questionWords("When did the storm wreck the boat shed? The STORM!")).toEqual(["storm", "wreck", "boat", "shed"]);
  expect(questionWords("Is it on?")).toEqual([]);
  expect(questionWords("Wer war Thornes Nachfolgerin?")).toEqual(["wer", "war", "thornes", "nachfolgerin"]);
});

test("markWords marks each word that starts with one of the question's, whole, at a word's start", () => {
  expect(markWords("The storm wrecked the boathouse; a boat was lost.", ["wreck", "boat"])).toEqual([
    { text: "The storm ", marked: false },
    { text: "wrecked", marked: true },
    { text: " the ", marked: false },
    { text: "boathouse", marked: true },
    { text: "; a ", marked: false },
    { text: "boat", marked: true },
    { text: " was lost.", marked: false },
  ]);
  // Not inside a word, any case, and a word with regex characters is taken as written.
  expect(markWords("Shipwreck. WRECK", ["wreck"])).toEqual([
    { text: "Shipwreck. ", marked: false },
    { text: "WRECK", marked: true },
  ]);
  expect(markWords("a+b (c) aab", ["a+b"]).filter((p) => p.marked)).toEqual([{ text: "a+b", marked: true }]);
  expect(markWords("no words", [])).toEqual([{ text: "no words", marked: false }]);
  expect(markWords("", ["x"])).toEqual([]);
});

test("reliefStep spreads the contours over the colour steps, the most crowded last", () => {
  expect([0, 1, 2, 3, 4].map((k) => reliefStep(k, 5))).toEqual([0, 2, 4, 6, 8]);
  expect(reliefStep(0, 1)).toBe(RELIEF_STEPS - 1);
  expect(reliefStep(8, 9)).toBe(8);
});

// ---- the model menus: a curated list of each, and any model folder from disk ----
import { aboutSize, DTYPE_SUFFIX, embedderSettings, explainLoadError, EMBEDDERS, embedInputs, folderModel, folderTree, GENERATORS, hfCommand, matchCurated, memoryNeed, weightsBytes } from "./logic";

test("the curated lists: today's two models first, each entry pinned to a commit, with its weights at its dtype", () => {
  expect(GENERATORS[0]).toBe(GENERATOR);
  expect(EMBEDDERS[0]).toBe(EMBEDDER);
  expect(GENERATORS.map((s) => s.id)).toEqual(["qwen3-0.6b", "smollm2-360m", "lfm2-1.2b", "gemma3-1b"]);
  expect(EMBEDDERS.map((s) => s.id)).toEqual(["all-minilm-l6-v2", "bge-small-en-v1.5", "arctic-embed-xs", "multilingual-e5-small", "all-mpnet-base-v2", "nomic-embed-v1.5"]);
  const all = [...GENERATORS, ...EMBEDDERS];
  expect(new Set(all.map((s) => storeFolder(s))).size).toBe(all.length);
  for (const s of all) {
    expect(s.hub!.revision, s.id).toMatch(/^[0-9a-f]{40}$/);
    expect(s.files.map((f) => f.path), s.id).toContain(`onnx/model${DTYPE_SUFFIX[s.dtype]}.onnx`);
    for (const f of ["config.json", "tokenizer.json", "tokenizer_config.json"]) expect(s.files.map((x) => x.path), s.id).toContain(f);
  }
  // The generators are q4f16 (the Lab needs shader-f16 anyway); every embedder says how it pools and what it puts before a text.
  for (const s of GENERATORS) expect([s.role, s.step, s.dtype]).toEqual(["the generator", "1b", "q4f16"]);
  for (const s of EMBEDDERS) expect([s.role, s.step, s.pooling !== undefined, s.prefix !== undefined]).toEqual(["the embedder", "1a", true, true]);
  // Today's folders keep their names, so what a reader already stored still loads.
  expect([storeFolder(GENERATOR), storeFolder(EMBEDDER)]).toEqual(["qwen3-0.6b@79346d3", "all-minilm-l6-v2@751bff3"]);
});

test("embedInputs puts the embedder's own label before a question or a chunk", () => {
  const e5 = EMBEDDERS.find((s) => s.id === "multilingual-e5-small")!;
  expect(embedInputs(e5, ["Who kept the light?"], "query")).toEqual(["query: Who kept the light?"]);
  expect(embedInputs(e5, ["A chunk."], "passage")).toEqual(["passage: A chunk."]);
  const bge = EMBEDDERS.find((s) => s.id === "bge-small-en-v1.5")!;
  expect(bge.pooling).toBe("cls");
  expect(embedInputs(bge, ["q"], "query")).toEqual(["Represent this sentence for searching relevant passages: q"]);
  expect(embedInputs(bge, ["c"], "passage")).toEqual(["c"]);
  expect(embedInputs(EMBEDDER, ["as is"], "query")).toEqual(["as is"]);
});

test("hfCommand and folderTree are drawn from the model's files", () => {
  expect(hfCommand(GENERATOR)).toBe('hf download onnx-community/Qwen3-0.6B-ONNX --revision 79346d370dfae34801d26993fda9ae2372900fd0 --include "*.json" --include "onnx/model_q4f16.onnx*" --local-dir ~/Downloads/qwen3-0.6b');
  expect(hfCommand(EMBEDDER)).toBe('hf download Xenova/all-MiniLM-L6-v2 --revision 751bff37182d3f1213fa05d7196b954e230abad9 --include "*.json" --include "onnx/model.onnx*" --local-dir ~/Downloads/all-minilm-l6-v2');
  expect(folderTree(EMBEDDER)).toBe(`all-minilm-l6-v2/
├── config.json
├── tokenizer.json
├── tokenizer_config.json
└── onnx/
    └── model.onnx    about 90 MB`);
});

test("aboutSize, weightsBytes and memoryNeed: a bigger generator needs more memory, and the warning says how much", () => {
  expect(aboutSize(670_018_573)).toBe("670 MB");
  expect(aboutSize(1_426_069_098)).toBe("1.4 GB");
  expect(weightsBytes(GENERATOR)).toBe(569_789_750);
  const big = GENERATORS.find((s) => s.id === "gemma3-1b")!;
  expect(memoryNeed(GENERATOR)).toBe(1);
  // Its graph and its weights' external data count together.
  expect(weightsBytes(big)).toBe(461_341 + 763_067_904);
  expect(memoryNeed(big)).toBe(1.5);
  expect(memoryWarning(2, big)).toBe("This device reports 2 GB of memory. The download may finish but the load fail: the generator needs about 1.5 GB free for the GPU.");
  expect(memoryWarning(4, big)).toBeNull();
});

/** A folder's files at the given sizes. */
const disk = (files: Record<string, number>) => new Map(Object.entries(files).map(([p, size]) => [p, { size }]));
const CHAT = JSON.stringify({ chat_template: "{{ messages }}" });

test("folderModel: a folder holding a listed model is that model", () => {
  const files = disk(Object.fromEntries(GENERATORS[1].files.map((f) => [f.path, f.size])));
  expect(folderModel(GENERATOR, "smol", files, { tokenizerConfig: CHAT })).toEqual({ spec: GENERATORS[1] });
  expect(matchCurated(files, GENERATORS)).toBe(GENERATORS[1]);
  expect(matchCurated(files, EMBEDDERS)).toBeNull();
});

test("folderModel: any other generator folder loads at the first dtype it has, with its external data", () => {
  const files = disk({ "config.json": 1, "generation_config.json": 1, "tokenizer.json": 2, "tokenizer_config.json": 3, "onnx/model_q4.onnx": 4, "onnx/model_q4.onnx_data": 500, "onnx/model_q4.onnx_data_1": 300, "onnx/model.onnx": 9, "README.md": 1 });
  const got = folderModel(GENERATOR, "lfm2-700m", files, { tokenizerConfig: CHAT });
  expect(got.spec).toMatchObject({ id: "other", name: '"lfm2-700m"', folder: "lfm2-700m", hub: null, dtype: "q4", role: "the generator", step: "1b" });
  expect(got.spec!.files.map((f) => [f.path, f.size])).toEqual([
    ["config.json", 1],
    ["generation_config.json", 1],
    ["tokenizer.json", 2],
    ["tokenizer_config.json", 3],
    ["onnx/model_q4.onnx", 4],
    ["onnx/model_q4.onnx_data", 500],
    ["onnx/model_q4.onnx_data_1", 300],
  ]);
  expect(weightsBytes(got.spec!)).toBe(804);
});

test("folderModel: a generator without a chat template can't build the prompt", () => {
  const files = disk({ "config.json": 1, "tokenizer.json": 2, "tokenizer_config.json": 3, "onnx/model_q4f16.onnx": 4 });
  expect(folderModel(GENERATOR, "base-model", files, { tokenizerConfig: "{}" })).toEqual({ spec: null, problem: expect.stringMatching(/no chat template/) });
});

test("folderModel: an embedder folder takes its pooling and its labels from the sentence-transformers files", () => {
  const files = disk({ "config.json": 1, "tokenizer.json": 2, "tokenizer_config.json": 3, "onnx/model_fp16.onnx": 40, "onnx/model.onnx": 80 });
  const plain = folderModel(EMBEDDER, "my-embedder", files, {});
  expect(plain.spec).toMatchObject({ id: "other", dtype: "fp32", pooling: "mean", prefix: { query: "", passage: "" }, role: "the embedder" });
  const tagged = folderModel(EMBEDDER, "arctic", files, {
    pooling: JSON.stringify({ pooling_mode_cls_token: true, pooling_mode_mean_tokens: false }),
    sentenceTransformers: JSON.stringify({ prompts: { query: "Represent: ", document: "" } }),
  });
  expect(tagged.spec).toMatchObject({ pooling: "cls", prefix: { query: "Represent: ", passage: "" } });
});

test("embedderSettings: a listed embedder's pooling and labels, as listed", () => {
  const bge = EMBEDDERS.find((s) => s.id === "bge-small-en-v1.5")!;
  expect(embedderSettings(bge, {})).toEqual([
    "Pooling: the first token (CLS), as listed.",
    'Labels: "Represent this sentence for searching relevant passages: " before the question, none before each chunk, as listed.',
  ]);
  const e5 = EMBEDDERS.find((s) => s.id === "multilingual-e5-small")!;
  expect(embedderSettings(e5, {})[1]).toBe('Labels: "query: " before the question, "passage: " before each chunk, as listed.');
  expect(embedderSettings(EMBEDDER, {})).toEqual(["Pooling: the mean of every token, as listed.", "Labels: none, as listed."]);
  expect(embedderSettings(GENERATOR, {})).toEqual([]);
});

test("embedderSettings: any other embedder folder says which file each setting came from, or that it's the Lab's guess", () => {
  const files = disk({ "config.json": 1, "tokenizer.json": 2, "tokenizer_config.json": 3, "onnx/model.onnx": 80 });
  const bare = folderModel(EMBEDDER, "bge-old", files, {}).spec!;
  expect(embedderSettings(bare, {})).toEqual([
    "Pooling: the mean of every token, a guess: the folder has no 1_Pooling/config.json. If the guess is wrong, retrieval finds worse chunks.",
    "Labels: none, a guess: the folder has no config_sentence_transformers.json. If the guess is wrong, retrieval finds worse chunks.",
  ]);
  const texts = {
    pooling: JSON.stringify({ pooling_mode_cls_token: true }),
    sentenceTransformers: JSON.stringify({ prompts: { query: "Represent: " } }),
  };
  expect(embedderSettings(folderModel(EMBEDDER, "arctic", files, texts).spec!, texts)).toEqual([
    "Pooling: the first token (CLS), from 1_Pooling/config.json.",
    'Labels: "Represent: " before the question, none before each chunk, from config_sentence_transformers.json.',
  ]);
  const noPrompts = { pooling: JSON.stringify({ pooling_mode_mean_tokens: true }), sentenceTransformers: "{}" };
  expect(embedderSettings(folderModel(EMBEDDER, "nomic", files, noPrompts).spec!, noPrompts)).toEqual([
    "Pooling: the mean of every token, from 1_Pooling/config.json.",
    "Labels: none, a guess: config_sentence_transformers.json lists no prompts.",
  ]);
});

test("folderModel: a folder with no model files in it is no model, and checkFolder gives the hint", () => {
  expect(folderModel(GENERATOR, "Pictures", disk({ "a.jpg": 1 }), {})).toEqual({ spec: null, problem: null });
  expect(folderModel(GENERATOR, "x", disk({ "config.json": 1, "tokenizer.json": 2, "tokenizer_config.json": 3 }), {})).toEqual({ spec: null, problem: null });
});

test("no listed generator keeps more than 600 MB of weights in one .onnx file: ONNX Runtime's WebAssembly memory can't hold the copies it makes of a bigger one", () => {
  for (const s of GENERATORS) for (const f of s.files.filter((x) => x.path.endsWith(".onnx"))) expect(f.size, `${s.id} ${f.path}`).toBeLessThan(600_000_000);
  const gemma = GENERATORS.find((s) => s.id === "gemma3-1b")!;
  expect(gemma.files.slice(-2).map((f) => f.path)).toEqual(["onnx/model_q4f16.onnx", "onnx/model_q4f16.onnx_data"]);
  expect(hfCommand(gemma)).toContain('--include "onnx/model_q4f16.onnx*"');
  expect(folderTree(gemma)).toMatch(/├── model_q4f16\.onnx\n    └── model_q4f16\.onnx_data    about 763 MB$/);
});

test("explainLoadError says what an out-of-memory load means: one weights file too big, or not enough memory left", () => {
  const big = { ...GENERATOR, name: "Big", files: [...GENERATOR.files.slice(0, -1), { path: "onnx/model_q4f16.onnx", what: "", size: 1_426_069_098 }] };
  const oom = "Can't create a session. ERROR_CODE: 6, ERROR_MESSAGE: std::bad_alloc";
  expect(explainLoadError(oom, big)).toBe(
    `${oom}. Big's weights are one 1.4 GB file, and ONNX Runtime's WebAssembly memory (4 GB at most) can't hold the copies it makes of a file that big. Pick a model whose weights are split into an .onnx_data file beside the .onnx file.`,
  );
  const llama = GENERATORS.find((s) => s.id === "gemma3-1b")!;
  expect(explainLoadError(oom, llama)).toBe(`${oom}. The browser ran out of memory setting the model up. Close other tabs and try again, or pick a smaller model.`);
  expect(explainLoadError("device lost", llama)).toBe("device lost");
});

test("no listed model is fp16: Transformers.js checks fp16 on the browser's default GPU, not the Lab's, and refuses when that one lacks shader-f16", () => {
  for (const s of [...GENERATORS, ...EMBEDDERS]) expect(s.dtype, s.id).not.toBe("fp16");
  const msg = "The device (webgpu) does not support fp16.";
  expect(explainLoadError(msg, EMBEDDER)).toBe(
    `${msg} Transformers.js asks the browser's default GPU whether it can run fp16, and on this computer that GPU can't, though the one the Lab uses can. Pick an fp32 or q4f16 model instead.`,
  );
});

test("folderModel takes an embedder folder's fp16 weights only when it has no other kind", () => {
  const files = disk({ "config.json": 1, "tokenizer.json": 2, "tokenizer_config.json": 3, "onnx/model_fp16.onnx": 40, "onnx/model_q4f16.onnx": 20 });
  expect(folderModel(EMBEDDER, "e", files, {}).spec!.dtype).toBe("q4f16");
});

test("the menu leaves out the generators whose answers came out as repeated words on a real GPU (Chrome, Intel Xe, 2026-12-03)", () => {
  const repos = GENERATORS.map((s) => s.hub!.repo);
  expect(repos).not.toContain("onnx-community/Qwen2.5-0.5B-Instruct");
  expect(repos).not.toContain("onnx-community/Llama-3.2-1B-Instruct-ONNX");
});

import { modelBlurb, formatParams } from "./logic";

test("formatParams says a model's size in words people read", () => {
  expect(formatParams(23)).toBe("23 million parameters");
  expect(formatParams(600)).toBe("0.6 billion parameters");
  expect(formatParams(1170)).toBe("1.2 billion parameters");
  expect(formatParams(1000)).toBe("1 billion parameters");
});

test("every listed model has a short blurb: who made it, its size and what sets it apart", () => {
  for (const s of [...GENERATORS, ...EMBEDDERS]) {
    expect(s.params, s.id).toBeGreaterThan(0);
    expect(s.about!.length, s.id).toBeGreaterThan(40);
    expect(s.about!.length, s.id).toBeLessThan(240);
  }
  expect(modelBlurb(GENERATOR)).toBe(`0.6 billion parameters. ${GENERATOR.about}`);
  expect(modelBlurb(EMBEDDER)).toMatch(/^23 million parameters\. .*256 tokens/);
});

test("mapHeight: 0.7 of the width when there's room, the room when there isn't, never flatter than 0.45 or 240px", () => {
  expect(mapHeight(800, null)).toBe(560);
  expect(mapHeight(800, 900)).toBe(560);
  expect(mapHeight(800, 420)).toBe(420);
  expect(mapHeight(800, 100)).toBe(360);
  expect(mapHeight(400, 100)).toBe(240);
});

test("gistId reads a gist's id from its id, its page or a raw file link", () => {
  const id = "6cad326836d38bd3a7ae";
  for (const typed of [
    id,
    `  ${id.toUpperCase()} `,
    `https://gist.github.com/octocat/${id}`,
    `gist.github.com/octocat/${id}#file-hello-md`,
    `https://gist.github.com/${id}`,
    `https://gist.github.com/octocat/${id}/0123abcd`,
    `https://gist.github.com/octocat/${id}.git`,
    `https://gist.githubusercontent.com/octocat/${id}/raw/abc123/hello.md`,
    `https://api.github.com/gists/${id}`,
  ])
    expect(gistId(typed), typed).toBe(id);
  expect(gistId("1234567")).toBe("1234567");
  for (const typed of ["", "hello", "https://github.com/octocat/6cad326836d38bd3a7ae", "https://gist.github.com/octocat", "https://example.com/gists/6cad326836d38bd3a7ae"])
    expect(gistId(typed), typed).toBeNull();
});

test("gistFiles keeps the .txt and .md files under a folder named for the gist", () => {
  const got = gistFiles({
    id: "6cad326836d38bd3a7ae",
    owner: { login: "octocat" },
    files: {
      "notes.md": { filename: "notes.md", content: "Hi." },
      "run.py": { filename: "run.py", content: "print()" },
      "big.TXT": { filename: "big.TXT", truncated: true, raw_url: "https://gist.githubusercontent.com/x" },
    },
  });
  expect(got.folder).toBe("gist-octocat-6cad326");
  expect(got.readable.map((f) => f.name)).toEqual(["gist-octocat-6cad326/notes.md", "gist-octocat-6cad326/big.TXT"]);
  expect(got.skipped).toEqual(["run.py"]);
  expect(gistFiles({ id: "abcdef0123", owner: null }).folder).toBe("gist-abcdef0");
});

test("gistProblem names a missing gist and GitHub's hourly limit", () => {
  expect(gistProblem(404, null)).toContain("no gist");
  expect(gistProblem(403, "0")).toContain("60 gists an hour");
  expect(gistProblem(403, "12")).toContain("answered 403");
});

test("gistQuestions splits a description into its summary and the questions after \" Try: \"", () => {
  expect(gistQuestions("Hurricane Melissa (2025). Try: Which island did it hit first? |  How strong was it? | ")).toEqual({
    summary: "Hurricane Melissa (2025).",
    questions: ["Which island did it hit first?", "How strong was it?"],
  });
  expect(gistQuestions("Just a gist.")).toEqual({ summary: "Just a gist.", questions: [] });
  expect(gistQuestions(null)).toEqual({ summary: "", questions: [] });
  // "Try:" with no space before it, or in lower case, is part of the summary.
  expect(gistQuestions("try: this").questions).toEqual([]);
});

test("sampleFolder and gistApiUrl", () => {
  expect(sampleFolder("Hurricane Melissa (2025)")).toBe("hurricane-melissa-2025");
  expect(sampleFolder("!!!")).toBe("sample");
  expect(gistApiUrl("abc123")).toBe("https://api.github.com/gists/abc123");
  expect(gistApiUrl("abc123", "def456")).toBe("https://api.github.com/gists/abc123/def456");
});

test("each sample gist is pinned to a full revision, and their folders are distinct and clean", () => {
  expect(SAMPLE_GISTS.length).toBeGreaterThan(0);
  for (const g of SAMPLE_GISTS) {
    expect(g.id).toMatch(/^[0-9a-f]{32}$/);
    expect(g.revision).toMatch(/^[0-9a-f]{40}$/);
    expect(sampleFolder(g.title)).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  }
  expect(new Set(SAMPLE_GISTS.map((g) => sampleFolder(g.title))).size).toBe(SAMPLE_GISTS.length);
  expect(sampleFolder("Spider-Man: Brand New Day")).toBe("spider-man-brand-new-day");
  expect(sampleFolder("The Odyssey (2026 film)")).toBe("the-odyssey-2026-film");
});

test("helpTab opens the WebGPU help on the tab for this browser", () => {
  expect(helpTab("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36")).toBe("chrome");
  expect(helpTab("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0")).toBe("chrome");
  expect(helpTab("Mozilla/5.0 (X11; Linux x86_64; rv:161.0) Gecko/20100101 Firefox/161.0")).toBe("firefox");
  expect(helpTab("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15")).toBe("other");
  expect(helpTab("")).toBe("other");
});
