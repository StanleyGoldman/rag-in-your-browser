// The Lab's release, stamped in by build.mjs (esbuild's define, from
// release.mjs's labVersion): "1.2.3" in a build of tag v1.2.3. The page shows
// it small at the foot of the Lab, so a bug report or screenshot says which
// release ran. The usage events (stanprogram#197) are to send it with each event.

declare const __LAB_VERSION__: string;

/** The release this build was made from; "dev" when nothing stamped it (the tests). */
export const VERSION: string = typeof __LAB_VERSION__ === "string" ? __LAB_VERSION__ : "dev";

/** Adds "Lab version <version>" as the Lab's last line. */
export function showVersion(root: HTMLElement, version: string): void {
  const line = document.createElement("p");
  line.className = "lab-version";
  line.textContent = `Lab version ${version}`;
  root.append(line);
}
