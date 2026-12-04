// `make release VERSION=x.y.z`: `node release.mjs x.y.z`. Refuses unless the
// checkout is a clean main in step with origin/main and vx.y.z is a new tag;
// then runs `make check`, tags vx.y.z (annotated), pushes the tag, creates a
// GitHub Release with gh, and runs the pages workflow on main so the live
// page is rebuilt with the release's version, watching it until it deploys.
// The Release's notes are the subject of every commit since the previous
// version tag, newest first. Work lands through pull requests, so the list
// holds each pull request's merge commit ("Merge pull request #N from …") as
// well as the commits it brought in.
//
// build.mjs imports labVersion() to stamp the version into lab.js.

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Why `make release VERSION=<version>` must stop here, or null when it may go on. Fetches origin's main and tags. */
export function preflight(version, cwd) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) return `Give the version as VERSION=x.y.z, three numbers with no leading v (got "${version}").`;
  const tag = `v${version}`;
  if (git(cwd, "status", "--porcelain") !== "") return "The tree has uncommitted changes. Commit or remove them first.";
  const branch = git(cwd, "branch", "--show-current");
  if (branch !== "main") return `You're on ${branch || "a detached HEAD"}, not main. Releases are cut from main.`;
  // The tags too, so the previous tag, and so the notes, are origin's.
  git(cwd, "fetch", "-q", "--tags", "origin", "main");
  const [ahead, behind] = git(cwd, "rev-list", "--left-right", "--count", "HEAD...origin/main").split(/\s+/).map(Number);
  if (behind > 0) return `main is behind origin/main by ${behind} commit(s). Pull first.`;
  if (ahead > 0) return `main is ahead of origin/main by ${ahead} commit(s). Push first, so the tag names a commit origin has.`;
  const here = git(cwd, "tag", "--list", tag);
  const there = git(cwd, "ls-remote", "--tags", "origin", `refs/tags/${tag}`);
  if (here || there) return `The tag ${tag} already exists${there ? " on origin" : " here"}. Pick the next version.`;
  if (!releaseNotes(cwd)) return `Nothing is committed since ${previousTag(cwd)}.`;
  return null;
}

/** The latest version tag reachable from HEAD, or null before the first release. */
function previousTag(cwd) {
  try {
    return git(cwd, "describe", "--tags", "--abbrev=0", "--match", "v[0-9]*");
  } catch {
    return null;
  }
}

/** The Release's notes: one "- subject" line per commit since the previous version tag, merge commits included, newest first. */
export function releaseNotes(cwd) {
  const from = previousTag(cwd);
  const subjects = git(cwd, "log", "--format=%s", from ? `${from}..HEAD` : "HEAD");
  return subjects ? subjects.split("\n").map((s) => `- ${s}\n`).join("") : "";
}

/**
 * The version a build stamps into the Lab: LAB_VERSION when set, else git
 * describe without the v. A clean checkout of tag v1.2.3 gives "1.2.3"; two
 * commits later "1.2.3-2-g<commit>"; before the first release the commit;
 * "-dirty" marks uncommitted changes; outside a git checkout "unknown".
 */
export function labVersion(cwd, env) {
  if (env.LAB_VERSION) return env.LAB_VERSION;
  try {
    return git(cwd, "describe", "--tags", "--match", "v[0-9]*", "--dirty", "--always").replace(/^v/, "");
  } catch {
    return "unknown";
  }
}

function run(command, args) {
  execFileSync(command, args, { stdio: "inherit" });
}

/** The first run in `runs` (newest first, as gh lists them) whose id isn't in `before`, or null. */
export function newRun(before, runs) {
  return runs.find((r) => !before.includes(r.databaseId)) ?? null;
}

/** What to say about the commit the page was built from, against the release's. */
export function deployedNote(tag, tagCommit, deployedCommit) {
  const short = (c) => c.slice(0, 7);
  return deployedCommit === tagCommit
    ? `The page shows ${tag.slice(1)}: it was built from ${short(deployedCommit)}, the release's commit.`
    : `main moved on before the deploy: the page was built from ${short(deployedCommit)}, not ${tag}'s ${short(tagCommit)}, so it shows a version after ${tag.slice(1)}.`;
}

const PAGES_RUNS = ["run", "list", "--workflow", "pages.yml", "--branch", "main", "--event", "workflow_dispatch", "--limit", "5", "--json", "databaseId,headSha,url"];
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Runs the pages workflow on main and watches it; returns the run (its commit and URL), or throws why it didn't deploy. */
function deployPages() {
  const listRuns = () => JSON.parse(execFileSync("gh", PAGES_RUNS, { encoding: "utf8" }));
  const before = listRuns().map((r) => r.databaseId);
  run("gh", ["workflow", "run", "pages.yml", "--ref", "main"]);
  // GitHub takes a few seconds to list a run it has just been asked for.
  let started = null;
  for (let i = 0; i < 30 && !started; i++) {
    sleep(2000);
    started = newRun(before, listRuns());
  }
  if (!started) throw new Error("the pages run never appeared");
  console.log(`Watching ${started.url}`);
  run("gh", ["run", "watch", String(started.databaseId), "--exit-status"]);
  return started;
}

// Run as `node release.mjs`, not imported by build.mjs or the tests.
// (import.meta.main would do, but needs Node 24.2; package.json allows 24.0.)
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = process.argv[2] ?? "";
  const cwd = process.cwd();
  const stop = (why) => {
    console.error(`make release: ${why}`);
    process.exit(1);
  };
  const refusal = preflight(version, cwd);
  if (refusal) stop(refusal);
  const notes = releaseNotes(cwd);
  run("make", ["check"]);
  // make check builds into dist/, which is ignored; anything else it changed
  // would be in the tag's tree but not in the commit.
  if (git(cwd, "status", "--porcelain") !== "") stop("make check left uncommitted changes. Nothing was tagged.");
  const tag = `v${version}`;
  run("git", ["tag", "-a", tag, "-m", tag]);
  run("git", ["push", "origin", `refs/tags/${tag}`]);
  try {
    run("gh", ["release", "create", tag, "--verify-tag", "--title", tag, "--notes", notes]);
  } catch {
    console.error(`The notes:\n${notes}`);
    stop(`${tag} is tagged and pushed, but the GitHub Release failed. Save the notes above to a file and retry: gh release create ${tag} --verify-tag --title ${tag} --notes-file <file>, then gh workflow run pages.yml --ref main`);
  }
  let deployed;
  try {
    deployed = deployPages();
  } catch (err) {
    stop(`${tag} is released, but the page didn't deploy (${err.message ?? err}). See the run above, then retry: gh workflow run pages.yml --ref main`);
  }
  console.log(deployedNote(tag, git(cwd, "rev-parse", `${tag}^{commit}`), deployed.headSha));
  console.log(`Released ${tag}.`);
}
