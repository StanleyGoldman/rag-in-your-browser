// PROTOTYPE, throw away. Question: stage 1's "How to turn WebGPU on" box now
// has more to say (Chrome's graphics acceleration and Vulkan, Firefox's pref,
// laptops with two GPUs) and should end by pointing at https://enablegpu.com/.
// What shape should that box take? Four variants on the real Lab, switched by
// ?variant=A|B|C|D, the bar at the bottom, or the ← → keys.
//
// ?gpu= picks why the Lab stopped: none (no adapter, the default), nof16 (an
// adapter without shader-f16), nowebgpu (no navigator.gpu). Runs on the
// tests' fake runtime, so no model loads. Start it with `make prototype`.
import { mount } from "../../src/lab";
import { fakeRuntime } from "../../src/fake-runtime";
import type { Adapter, GPU } from "../../src/gpu";

const params = new URLSearchParams(location.search);
type Reason = "none" | "nof16" | "nowebgpu";
const reason = (["none", "nof16", "nowebgpu"].includes(params.get("gpu") ?? "") ? params.get("gpu") : "none") as Reason;

const NVIDIA = { features: new Set<string>(), info: { vendor: "nvidia", architecture: "blackwell" }, requestDevice: async () => ({}) } as unknown as Adapter;
const gpu: GPU | undefined =
  reason === "nowebgpu" ? undefined : ({ requestAdapter: async () => (reason === "nof16" ? NVIDIA : null) } as unknown as GPU);

const root = document.getElementById("lab")!;
await mount(root, fakeRuntime({ gpu }).runtime);

const h = (html: string) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};
const LINK = `<a href="https://enablegpu.com/" target="_blank" rel="noopener">enablegpu.com</a>`;

// ---- the tips, shared by every variant (only the shape changes) ----
const CHROME = [
  `In <code>chrome://settings/system</code>, turn on <strong>Use graphics acceleration when available</strong> and press Relaunch.`,
  `On Linux, open <code>chrome://flags</code>, set <strong>Vulkan</strong> (<code>#enable-vulkan</code>) to Enabled, and press Relaunch. If the Lab still finds no GPU, set <strong>Unsafe WebGPU Support</strong> (<code>#enable-unsafe-webgpu</code>) to Enabled too.`,
  `<code>chrome://gpu</code> lists, under Dawn Info, each GPU WebGPU can use and whether it has <code>shader-f16</code>.`,
];
const FIREFOX = [
  `Open <code>about:config</code>, set <code>dom.webgpu.enabled</code> to <code>true</code>, then quit Firefox fully and start it again.`,
  `In Settings, under Performance, leave <strong>Use hardware acceleration when available</strong> on.`,
];
const TWO_GPUS = `On a laptop with two GPUs, the Lab uses whichever one offers <code>shader-f16</code>. Chrome on Linux can leave it off for an Nvidia card, so the Lab runs on the built-in GPU instead.`;
const STUCK = `Still stuck? ${LINK} tests WebGPU in this browser and has a guide for each browser, and one for Linux.`;
const AFTER = `After a change, reload this page. The line above should say WebGPU is ready, and list a GPU with shader-f16.`;
const li = (xs: string[]) => xs.map((x) => `<li>${x}</li>`).join("");

interface Variant {
  key: string;
  name: string;
  /** The element that takes #lab-gpu-help's place. */
  html(): string;
  wire?(el: HTMLElement): void;
}

const VARIANTS: Variant[] = [
  {
    key: "A",
    name: "Same fold, grouped by browser, the link as its last line",
    html: () => `<details id="lab-gpu-help" class="lab-help" open>
<summary>How to turn WebGPU on</summary>
<p>Chrome and Edge on Windows and macOS have WebGPU on already. On Linux it's behind settings, and a browser can report WebGPU as on while giving pages no GPU.</p>
<p class="proto-h">Chrome and Edge</p><ul>${li(CHROME)}</ul>
<p class="proto-h">Firefox</p><ul>${li(FIREFOX)}</ul>
<p class="proto-h">Two GPUs</p><p>${TWO_GPUS}</p>
<p>${AFTER}</p>
<p class="proto-stuck">${STUCK}</p>
</details>`,
  },
  {
    key: "B",
    name: "Tabs by browser, this browser's tab picked for you",
    html: () => `<div id="lab-gpu-help" class="lab-help proto-tabs">
<p class="lab-label">How to turn WebGPU on</p>
<div class="proto-tabbar" role="tablist">
<button type="button" role="tab" data-tab="chrome">Chrome and Edge</button><button type="button" role="tab" data-tab="firefox">Firefox</button><button type="button" role="tab" data-tab="other">Something else</button>
</div>
<div data-panel="chrome"><ol>${li(CHROME)}</ol><p class="lab-hint">${TWO_GPUS}</p></div>
<div data-panel="firefox"><ol>${li(FIREFOX)}</ol></div>
<div data-panel="other"><p>Safari, phones and other browsers each have their own steps. ${LINK} has a guide for each.</p></div>
<p class="lab-hint">${AFTER}</p>
<p class="proto-stuck">${STUCK}</p>
</div>`,
    wire(el) {
      const pick = (tab: string) => {
        for (const b of el.querySelectorAll<HTMLElement>("[data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
        for (const p of el.querySelectorAll<HTMLElement>("[data-panel]")) p.hidden = p.dataset.panel !== tab;
      };
      el.querySelector(".proto-tabbar")!.addEventListener("click", (e) => {
        const t = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
        if (t) pick(t.dataset.tab!);
      });
      pick(/Firefox\//.test(navigator.userAgent) ? "firefox" : /Chrome\//.test(navigator.userAgent) ? "chrome" : "other");
    },
  },
  {
    key: "C",
    name: "Link first: one button to enablegpu.com, the tips folded beneath",
    html: () => `<div id="lab-gpu-help" class="lab-help proto-linkfirst">
<p><a class="lab-btn lab-btn-primary proto-go" href="https://enablegpu.com/" target="_blank" rel="noopener">Test WebGPU at enablegpu.com ↗</a></p>
<p class="lab-hint">It checks this browser, says what's wrong, and has a guide for each browser, and one for Linux. ${AFTER}</p>
<details class="proto-sub"><summary>Or try what worked on my Linux laptop</summary>
<p class="proto-h">Chrome and Edge</p><ul>${li(CHROME)}</ul>
<p class="proto-h">Firefox</p><ul>${li(FIREFOX)}</ul>
<p>${TWO_GPUS}</p>
</details>
</div>`,
  },
  {
    key: "D",
    name: "By what went wrong: only the tips for this failure (try ?gpu=none|nof16|nowebgpu)",
    html: () => {
      const forReason: Record<Reason, string> = {
        none: `<p class="proto-h">No GPU at all</p><p>The browser has WebGPU, but its GPU is turned off or blocklisted.</p><ul>${li([CHROME[0], CHROME[1], FIREFOX[1]])}</ul>`,
        nof16: `<p class="proto-h">A GPU without shader-f16</p><p>The generator needs 16-bit maths on the GPU, and none of the GPUs here offered it.</p><ul>${li([CHROME[1], CHROME[2]])}</ul><p>${TWO_GPUS}</p>`,
        nowebgpu: `<p class="proto-h">No WebGPU</p><p>This browser doesn't give pages WebGPU at all.</p><ul>${li([FIREFOX[0], `Or open the Lab in a current Chrome or Edge.`])}</ul>`,
      };
      return `<details id="lab-gpu-help" class="lab-help" open>
<summary>How to fix this</summary>
${forReason[reason]}
<p>${AFTER}</p>
<p class="proto-stuck">${STUCK}</p>
</details>`;
    },
  },
];

// ---- the switcher: inside #lab, where the --lab-* colours live ----
const original = root.querySelector<HTMLElement>("#lab-gpu-help");
let current = Math.max(0, VARIANTS.findIndex((v) => v.key === params.get("variant")));
function apply() {
  const v = VARIANTS[current];
  const el = h(v.html());
  const old = root.querySelector("#lab-gpu-help");
  if (old) old.replaceWith(el);
  else root.querySelector("#lab-gpu-tried")!.after(el);
  v.wire?.(el);
}
const bar = h(`<div class="proto-switch"><button type="button" aria-label="Previous variant">←</button><span></span><button type="button" aria-label="Next variant">→</button></div>`);
const label = bar.querySelector("span")!;
const show = () => (label.textContent = `PROTOTYPE · ${VARIANTS[current].key} · ${VARIANTS[current].name} · gpu=${reason}`);
function go(step: number) {
  current = (current + step + VARIANTS.length) % VARIANTS.length;
  apply();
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
if (!original) console.warn("PROTOTYPE: #lab-gpu-help was already gone; adding the variant after the GPU list.");
apply();
root.append(bar);
show();
