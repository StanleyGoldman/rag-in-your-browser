// The Lab's release, stamped in by build.mjs (esbuild's define, from
// release.mjs's labVersion): "1.2.3" in a build of tag v1.2.3. Every usage
// event carries it (events.ts), so the page's numbers say which release ran.
// The page shows it only in the header's About card (markup.ts), for a bug
// report to quote, linked to that build on GitHub (versionUrl).

declare const __LAB_VERSION__: string;

/** The release this build was made from; "dev" when nothing stamped it (the tests). */
export const VERSION: string = typeof __LAB_VERSION__ === "string" ? __LAB_VERSION__ : "dev";

/** The Lab's repository on GitHub: the About card links its code and its issues. */
export const REPO = "https://github.com/StanleyGoldman/rag-in-your-browser";

/**
 * Where GitHub shows a build's code: the release's page for "1.2.3", the
 * commit's for "1.2.3-4-g<commit>" or a bare commit (each with or without
 * "-dirty"), and the repository for anything else ("dev", "unknown", a
 * LAB_VERSION that is neither).
 */
export function versionUrl(version: string): string {
  if (/^\d+\.\d+\.\d+$/.test(version)) return `${REPO}/releases/tag/v${version}`;
  const commit = /^(?:.+-\d+-g)?([0-9a-f]{7,40})(?:-dirty)?$/.exec(version);
  return commit ? `${REPO}/commit/${commit[1]}` : REPO;
}
