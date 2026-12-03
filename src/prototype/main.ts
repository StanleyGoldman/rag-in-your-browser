// PROTOTYPE (prototype/lab-layout): the layout prototype's entry. Mounts the
// real Lab (lab.ts) on the demo runtime in the variant ?variant= names, and
// draws the floating switcher. `make prototype` serves it. Throwaway.

import { mount } from "../lab";
import { EMBEDDER, GENERATOR } from "../logic";
import { demoRuntime, resetDemoStore } from "./demo-runtime";
import { VARIANTS } from "./variants";

const params = new URLSearchParams(location.search);
const at = Math.max(0, VARIANTS.findIndex((v) => v.key === (params.get("variant") ?? "A").toUpperCase()));
const variant = VARIANTS[at];

const root = document.getElementById("lab")!;
root.classList.add("pv-root", `pv-root-${variant.key.toLowerCase()}`);
void mount(root, demoRuntime({ generator: GENERATOR, embedder: EMBEDDER }), variant.html);

// ---- the setup card: give way to the workspace once both models are loaded ----
const loaded = (id: string) => root.querySelector(`#lab-${id}-status`)?.classList.contains("lab-good") ?? false;
let wasReady = false;
const watch = () => {
  for (const id of ["gen", "emb"]) root.querySelector(`.pv-item[data-model="${id}"]`)?.classList.toggle("pv-item-done", loaded(id));
  const ready = loaded("gen") && loaded("emb");
  root.classList.toggle("pv-ready", ready);
  if (ready && !wasReady) {
    root.classList.remove("pv-setup-open");
    // C: move on to the next stage.
    const strip = root.querySelector<HTMLElement>(".pv-strip");
    const stage2 = root.querySelector<HTMLElement>("#pv-stage-2");
    if (strip && stage2) strip.scrollTo({ left: stage2.offsetLeft - strip.offsetLeft - 14, behavior: "smooth" });
  }
  wasReady = ready;
};
new MutationObserver(watch).observe(root, { subtree: true, attributes: true, attributeFilter: ["class"], childList: true });
root.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest(".pv-models-btn")) root.classList.toggle("pv-setup-open");
  if (t.closest(".pv-close-setup")) root.classList.remove("pv-setup-open");
});

// ---- the switcher: ← and → cycle, the URL keeps the variant ----
const go = (step: number) => {
  const next = VARIANTS[(at + step + VARIANTS.length) % VARIANTS.length];
  params.set("variant", next.key);
  location.search = params.toString();
};
const bar = document.createElement("div");
bar.className = "pv-switcher";
bar.innerHTML = `<button type="button" aria-label="Previous variant">←</button>
<span><strong>${variant.key}</strong> ${variant.name}</span>
<button type="button" aria-label="Next variant">→</button>
<button type="button" class="pv-reset" title="Forget the fake downloads, so the Lab starts from the download again">Reset downloads</button>`;
const [prev, next, reset] = bar.querySelectorAll("button");
prev.onclick = () => go(-1);
next.onclick = () => go(1);
reset.onclick = () => {
  resetDemoStore();
  location.reload();
};
// Inside #lab, where the --lab-* colours are set. mount() drew its markup synchronously already.
root.append(bar);
document.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("input, textarea, [contenteditable]") || e.altKey || e.metaKey || e.ctrlKey) return;
  if (e.key === "ArrowLeft") go(-1);
  if (e.key === "ArrowRight") go(1);
});
