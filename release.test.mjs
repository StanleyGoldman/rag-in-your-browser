// @vitest-environment node
// release.mjs against throwaway git repos: a bare "origin" and a clone of it
// on main, in a temp folder that each test gets fresh.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { deployedNote, labVersion, newRun, preflight, releaseNotes } from "./release.mjs";

let dir = "";
let repo = "";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function commit(cwd, file, subject) {
  writeFileSync(join(cwd, file), subject);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", subject);
}

/** A clone at `name` of the shared origin, with an identity for commits. */
function clone(name) {
  const path = join(dir, name);
  git(dir, "clone", "-q", join(dir, "origin.git"), path);
  git(path, "config", "user.name", "Test");
  git(path, "config", "user.email", "test@example.invalid");
  git(path, "config", "commit.gpgsign", "false");
  git(path, "config", "tag.gpgsign", "false");
  return path;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "release-test-"));
  git(dir, "init", "-q", "--bare", "-b", "main", "origin.git");
  repo = clone("work");
  git(repo, "switch", "-q", "-c", "main");
  commit(repo, "a.txt", "First commit");
  git(repo, "push", "-q", "-u", "origin", "main");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("preflight passes a clean main in step with origin/main", () => {
  expect(preflight("1.2.3", repo)).toBeNull();
});

test("preflight refuses a dirty tree", () => {
  writeFileSync(join(repo, "a.txt"), "changed");
  expect(preflight("1.2.3", repo)).toMatch(/uncommitted/);
});

test("preflight refuses an untracked file", () => {
  writeFileSync(join(repo, "new.txt"), "new");
  expect(preflight("1.2.3", repo)).toMatch(/uncommitted/);
});

test("preflight refuses another branch", () => {
  git(repo, "switch", "-q", "-c", "feature");
  expect(preflight("1.2.3", repo)).toMatch(/on feature, not main/);
});

test("preflight refuses main behind origin/main, fetching to find out", () => {
  const other = clone("other");
  commit(other, "b.txt", "Pushed from elsewhere");
  git(other, "push", "-q", "origin", "main");
  expect(preflight("1.2.3", repo)).toMatch(/behind origin\/main by 1/);
});

test("preflight refuses main ahead of origin/main", () => {
  commit(repo, "b.txt", "Not pushed yet");
  expect(preflight("1.2.3", repo)).toMatch(/ahead of origin\/main by 1/);
});

test.each(["", "1.2", "v1.2.3", "1.2.3-rc1", "01.2.3"])("preflight refuses the version %j", (version) => {
  expect(preflight(version, repo)).toMatch(/VERSION=x\.y\.z/);
});

test("preflight refuses a version whose tag origin already has", () => {
  git(repo, "tag", "v1.2.3");
  git(repo, "push", "-q", "origin", "v1.2.3");
  git(repo, "tag", "-d", "v1.2.3");
  expect(preflight("1.2.3", repo)).toMatch(/v1\.2\.3 already exists/);
});

test("preflight refuses when nothing is committed since the latest version tag", () => {
  git(repo, "tag", "v0.1.0");
  expect(preflight("0.2.0", repo)).toMatch(/Nothing is committed since v0\.1\.0/);
});

test("preflight refuses a version tagged here but not pushed", () => {
  git(repo, "tag", "v1.2.3");
  expect(preflight("1.2.3", repo)).toMatch(/v1\.2\.3 already exists/);
});

test("releaseNotes lists every commit's subject when there's no earlier tag", () => {
  commit(repo, "b.txt", "Second commit");
  expect(releaseNotes(repo)).toBe("- Second commit\n- First commit\n");
});

test("releaseNotes starts from origin's latest version tag after preflight, even one this clone hadn't fetched", () => {
  const other = clone("other");
  git(other, "tag", "v0.1.0");
  git(other, "push", "-q", "origin", "v0.1.0");
  commit(repo, "b.txt", "Second commit");
  git(repo, "push", "-q", "origin", "main");
  expect(preflight("0.2.0", repo)).toBeNull();
  expect(releaseNotes(repo)).toBe("- Second commit\n");
});

test("releaseNotes lists the subjects since the latest version tag, newest first", () => {
  git(repo, "tag", "v0.1.0");
  commit(repo, "b.txt", "Add the version line");
  commit(repo, "c.txt", "Fix the release notes");
  expect(releaseNotes(repo)).toBe("- Fix the release notes\n- Add the version line\n");
});

test("labVersion is x.y.z on a clean checkout of tag vx.y.z", () => {
  git(repo, "tag", "-a", "v0.2.0", "-m", "v0.2.0");
  expect(labVersion(repo, {})).toBe("0.2.0");
});

test("labVersion names the tag, the commits since it and the commit after a release", () => {
  git(repo, "tag", "-a", "v0.2.0", "-m", "v0.2.0");
  commit(repo, "b.txt", "After the release");
  expect(labVersion(repo, {})).toMatch(/^0\.2\.0-1-g[0-9a-f]{7,}$/);
});

test("labVersion says when the tree has uncommitted changes", () => {
  git(repo, "tag", "-a", "v0.2.0", "-m", "v0.2.0");
  writeFileSync(join(repo, "a.txt"), "changed");
  expect(labVersion(repo, {})).toBe("0.2.0-dirty");
});

test("labVersion is the commit before the first release", () => {
  expect(labVersion(repo, {})).toMatch(/^[0-9a-f]{7,}$/);
});

test("labVersion is LAB_VERSION when it's set", () => {
  expect(labVersion(repo, { LAB_VERSION: "9.9.9" })).toBe("9.9.9");
});

test("labVersion is unknown outside a git checkout", () => {
  expect(labVersion(dir, {})).toBe("unknown");
});

test("newRun picks the pages run that wasn't listed before the release started it", () => {
  const runs = [{ databaseId: 9 }, { databaseId: 8 }, { databaseId: 7 }];
  expect(newRun([8, 7], runs)).toEqual({ databaseId: 9 });
  expect(newRun([9, 8, 7], runs)).toBeNull();
  expect(newRun([], [])).toBeNull();
});

test("deployedNote says whether the page was built from the release's commit", () => {
  const tagCommit = "41249c6aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  expect(deployedNote("v1.0.0", tagCommit, tagCommit)).toBe("The page shows 1.0.0: it was built from 41249c6, the release's commit.");
  expect(deployedNote("v1.0.0", tagCommit, "9b8acbfbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")).toBe("main moved on before the deploy: the page was built from 9b8acbf, not v1.0.0's 41249c6, so it shows a version after 1.0.0.");
});
