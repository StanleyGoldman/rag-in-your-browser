// @vitest-environment node
// SAMPLE_GISTS (src/logic.ts) against the published gists' records: each
// topic's gist.json, which publish.mjs writes, in topics.json's order. A gist
// republished with a new revision fails this until its pin in SAMPLE_GISTS
// is bumped too.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { SAMPLE_GISTS } from "../../src/logic.ts";

const dir = new URL("../../content/wikipedia/", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, dir), "utf8"));

test("SAMPLE_GISTS lists every published Wikipedia gist, in topics.json's order, at its recorded revision", () => {
  const published = read("topics.json").map(({ slug }) => {
    const { id, revision, title } = read(`${slug}/gist.json`);
    return { id, revision, title };
  });
  expect(SAMPLE_GISTS).toEqual(published);
});
