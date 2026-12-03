// PROTOTYPE, throwaway. Embeds the Lab's lighthouse sample and its hard
// question with all-MiniLM-L6-v2 in Node, the way the Lab does it in the
// browser (src/logic.ts chunks and maps, mean pooling, normalized), and
// writes prototype/map/real-data.json for the map prototype.
//
//   node prototype/map/embed-sample.ts [model folder]
//
// The model folder defaults to ~/Downloads/all-minilm-l6-v2, the one the
// README's `hf download` line makes. It runs on the CPU (onnxruntime-node),
// so its numbers match the Lab's WebGPU ones to a few decimal places.
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { env, pipeline } from "@huggingface/transformers";
import { CHUNK_DEFAULTS, TOP_K, chunkText, cosine, pca, project } from "../../src/logic.ts";
import { SAMPLE } from "../../src/sample.ts";

const QUESTION = "When did the storm wreck the boat shed?";
const folder = resolve(process.argv[2] ?? `${homedir()}/Downloads/all-minilm-l6-v2`);

env.allowRemoteModels = false;
env.localModelPath = `${dirname(folder)}/`;
const embedder = await pipeline("feature-extraction", basename(folder), { dtype: "fp32" });
const embed = async (texts: string[]) => {
  const t = await embedder(texts, { pooling: "mean", normalize: true });
  const d = t.dims[t.dims.length - 1];
  const data = t.data as Float32Array;
  return texts.map((_, i) => data.slice(i * d, (i + 1) * d));
};

const chunks = chunkText(SAMPLE, CHUNK_DEFAULTS);
const vectors = await embed(chunks.map((c) => c.text));
const [q] = await embed([QUESTION]);
const fit = pca(vectors);
const qPoint = project(fit, q);

const out = {
  model: "Xenova/all-MiniLM-L6-v2 (fp32, CPU)",
  question: QUESTION,
  topK: TOP_K,
  dims: q.length,
  /** The share of the chunks' spread each map axis keeps. */
  explained: fit.explained,
  questionPoint: qPoint,
  chunks: chunks.map((c, i) => {
    const [x, y] = fit.points[i];
    let total = 0;
    for (let j = 0; j < q.length; j++) total += (q[j] - vectors[i][j]) ** 2;
    return {
      index: c.index,
      paragraph: c.paragraph,
      words: c.words,
      text: c.text,
      point: [x, y],
      score: cosine(vectors[i], q),
      /** Squared distance to the question: in all 384 dimensions, and on the map's two axes. For unit vectors, total = 2 − 2·score. */
      total,
      shown: (x - qPoint[0]) ** 2 + (y - qPoint[1]) ** 2,
    };
  }),
};

const path = fileURLToPath(new URL("./real-data.json", import.meta.url));
writeFileSync(path, `${JSON.stringify(out, null, 1)}\n`);
console.log(`${chunks.length} chunks; map keeps ${(100 * (fit.explained[0] + fit.explained[1])).toFixed(1)}% of the spread. Wrote ${path}`);
for (const c of [...out.chunks].sort((a, b) => b.score - a.score)) console.log(c.score.toFixed(3), c.total.toFixed(3), c.shown.toFixed(3), c.text.slice(0, 50));
