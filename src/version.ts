// The Lab's release, stamped in by build.mjs (esbuild's define, from
// release.mjs's labVersion): "1.2.3" in a build of tag v1.2.3. Every usage
// event carries it (events.ts), so the page's numbers say which release ran.

declare const __LAB_VERSION__: string;

/** The release this build was made from; "dev" when nothing stamped it (the tests). */
export const VERSION: string = typeof __LAB_VERSION__ === "string" ? __LAB_VERSION__ : "dev";
