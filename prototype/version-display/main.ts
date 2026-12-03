// PROTOTYPE, throw away. Question: the version line at the foot of the Lab
// was too intrusive (dropped in 1fb4017); where can the build version show
// without being in the way? Five placements on the real Lab, switched by
// ?variant=A|B|C|D|E, the bar at the bottom, or the ← → keys. ?v=1.2.3 swaps
// the version string, to see a clean release beside a between-releases build.
//
// Runs on the tests' fake runtime: the header and all six stages draw, no
// model loads. Start it with `make prototype`.
import { mount } from "../../src/lab";
import { fakeRuntime } from "../../src/fake-runtime";
import { VERSION } from "../../src/version";

const REPO = "https://github.com/StanleyGoldman/rag-in-your-browser";
const params = new URLSearchParams(location.search);
const version = params.get("v") ?? VERSION;
/** A release's page for "1.2.3"; the commit's for "1.2.3-4-gabc1234"; the repo otherwise. */
const versionUrl = (v: string) => {
  const commit = /-g([0-9a-f]+)(-dirty)?$/.exec(v);
  if (commit) return `${REPO}/commit/${commit[1]}`;
  return /^\d+\.\d+\.\d+$/.test(v) ? `${REPO}/releases/tag/v${v}` : REPO;
};

const root = document.getElementById("lab")!;
void mount(root, fakeRuntime().runtime);

const h = (html: string) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};
const link = (text: string) => `<a href="${versionUrl(version)}" target="_blank" rel="noopener">${text}</a>`;

interface Variant {
  key: string;
  name: string;
  /** Adds the variant to the page; returns what takes it away again. */
  apply(): () => void;
}

const VARIANTS: Variant[] = [
  {
    key: "A",
    name: "Header corner: small mono text at the right end of the title row",
    apply() {
      const el = h(`<span class="proto-corner lab-mono">${link(`v${version}`)}</span>`);
      root.querySelector(".lab-bar-row")!.append(el);
      return () => el.remove();
    },
  },
  {
    key: "B",
    name: "In the fold: last line of “What this is”, gone when the fold is closed",
    apply() {
      const el = h(`<p class="lab-hint proto-fold">Lab version <span class="lab-mono">${version}</span> · ${link("source on GitHub")}</p>`);
      root.querySelector(".lab-intro-body")!.append(el);
      return () => el.remove();
    },
  },
  {
    key: "C",
    name: "About button: an “i” in the header opens a small card (click it)",
    apply() {
      const btn = h(`<button type="button" class="proto-about-btn" aria-label="About this Lab" popovertarget="proto-about">i</button>`);
      const card = h(`<div id="proto-about" class="proto-about" popover>
<p><strong>RAG in your browser</strong></p>
<p class="lab-hint">Version <span class="lab-mono">${version}</span> <button type="button" class="lab-btn proto-copy">Copy</button></p>
<p class="lab-hint">${link("This build on GitHub")} · <a href="${REPO}/issues" target="_blank" rel="noopener">Report a problem</a></p>
</div>`);
      card.querySelector(".proto-copy")!.addEventListener("click", (e) => {
        void navigator.clipboard?.writeText(version);
        (e.target as HTMLElement).textContent = "Copied";
      });
      root.querySelector(".lab-bar-row")!.append(btn);
      root.append(card);
      return () => (btn.remove(), card.remove());
    },
  },
  {
    key: "D",
    name: "Colophon: a narrow last card after stage 6 (scroll the strip to its end →)",
    apply() {
      const el = h(`<aside class="lab-step proto-colophon" aria-label="About this Lab">
<h2>About this Lab</h2>
<p class="lab-hint">Version<br><span class="lab-mono">${version}</span></p>
<p class="lab-hint">${link("This build on GitHub")}</p>
<p class="lab-hint"><a href="${REPO}/issues" target="_blank" rel="noopener">Report a problem</a></p>
<p class="lab-hint">Written for a Post on <a href="https://stanprogram.com/" target="_blank" rel="noopener">stanprogram.com</a>.</p>
</aside>`);
      const strip = root.querySelector<HTMLElement>(".lab-strip")!;
      strip.append(el);
      strip.scrollTo({ left: strip.scrollWidth });
      return () => (el.remove(), strip.scrollTo({ left: 0 }));
    },
  },
  {
    key: "E",
    name: "Off the page: hover the title for a tooltip; also data-lab-version on #lab and one console line",
    apply() {
      const title = root.querySelector<HTMLElement>(".lab-title")!;
      title.title = `Lab version ${version}`;
      root.dataset.labVersion = version;
      console.info(`RAG in your browser, Lab version ${version} (${versionUrl(version)})`);
      return () => (title.removeAttribute("title"), delete root.dataset.labVersion);
    },
  },
];

// ---- the switcher: inside #lab, where the --lab-* colours live ----
let current = Math.max(0, VARIANTS.findIndex((v) => v.key === params.get("variant")));
let undo = VARIANTS[current].apply();
const bar = h(`<div class="proto-switch"><button type="button" aria-label="Previous variant">←</button><span></span><button type="button" aria-label="Next variant">→</button></div>`);
const label = bar.querySelector("span")!;
const show = () => (label.textContent = `PROTOTYPE · ${VARIANTS[current].key} · ${VARIANTS[current].name} · version “${version}”`);
function go(step: number) {
  undo();
  current = (current + step + VARIANTS.length) % VARIANTS.length;
  undo = VARIANTS[current].apply();
  params.set("variant", VARIANTS[current].key);
  history.replaceState(null, "", `?${params}`);
  show();
}
const [prev, next] = bar.querySelectorAll("button");
prev.addEventListener("click", () => go(-1));
next.addEventListener("click", () => go(1));
addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
  if (e.key === "ArrowLeft") go(-1);
  if (e.key === "ArrowRight") go(1);
});
root.append(bar);
show();
