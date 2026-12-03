import { expect, test } from "vitest";
import { versionUrl } from "./version";

const REPO = "https://github.com/StanleyGoldman/rag-in-your-browser";

test("versionUrl names the release, the commit, or the repository when the version is neither", () => {
  expect(versionUrl("0.2.0")).toBe(`${REPO}/releases/tag/v0.2.0`);
  expect(versionUrl("0.2.0-41-gc2384da")).toBe(`${REPO}/commit/c2384da`);
  expect(versionUrl("0.2.0-41-gc2384da-dirty")).toBe(`${REPO}/commit/c2384da`);
  // Before the first release, git describe gives the commit alone.
  expect(versionUrl("c2384da")).toBe(`${REPO}/commit/c2384da`);
  expect(versionUrl("0.2.0-dirty")).toBe(REPO);
  expect(versionUrl("dev")).toBe(REPO);
  expect(versionUrl("unknown")).toBe(REPO);
});
