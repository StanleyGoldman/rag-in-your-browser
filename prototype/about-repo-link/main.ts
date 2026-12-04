// PROTOTYPE, throw away. Question: what should the header's About card look
// like once the Copy button goes and a link to the GitHub repo comes in?
// Mounts the real Lab, then swaps the About card (and, in C, the "i" button)
// for the variant named by ?v=a|b|c|d. A bar at the bottom switches variants.

// The real Lab comes from lab.js, loaded before this script (serve.mjs).
import { VERSION, versionUrl } from "../../src/version";

const REPO = "https://github.com/StanleyGoldman/rag-in-your-browser";
const REPO_SHORT = "StanleyGoldman/rag-in-your-browser";
const ext = `target="_blank" rel="noopener"`;
const GH_MARK = `<svg class="proto-gh" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>`;

const VARIANTS: Record<string, { name: string; note: string; card?: string; button?: string }> = {
  a: {
    name: "A · Two plain lines",
    note: "Today's card minus Copy: the version (linked to its build) and a repo link under it.",
    card: `<p><strong>RAG in your browser</strong></p>
<p class="lab-hint">Version <a class="lab-mono" href="${versionUrl(VERSION)}" ${ext}>${VERSION}</a></p>
<p class="lab-hint"><a href="${REPO}" ${ext}>Source on GitHub</a></p>`,
  },
  b: {
    name: "B · Repo first",
    note: "The repo is the card's headline, with the GitHub mark; the version is a small line under it.",
    card: `<p><a class="proto-repo" href="${REPO}" ${ext}>${GH_MARK}<span>${REPO_SHORT}</span></a></p>
<p class="lab-hint">Version <a class="lab-mono" href="${versionUrl(VERSION)}" ${ext}>${VERSION}</a></p>`,
  },
  c: {
    name: "C · No card",
    note: "The \"i\" becomes a GitHub mark that goes straight to the repo; the version shows on hover only.",
    button: `<a id="lab-about-btn" class="lab-about-btn proto-gh-btn" href="${REPO}" ${ext} title="Source on GitHub · version ${VERSION}" aria-label="Source on GitHub">${GH_MARK}</a>`,
  },
  d: {
    name: "D · Link list",
    note: "Labelled rows: the version, the source, and where to report a bug.",
    card: `<p><strong>RAG in your browser</strong></p>
<dl class="proto-rows">
<dt>Version</dt><dd><a class="lab-mono" href="${versionUrl(VERSION)}" ${ext}>${VERSION}</a></dd>
<dt>Source</dt><dd><a href="${REPO}" ${ext}>${REPO_SHORT}</a></dd>
<dt>Bugs</dt><dd><a href="${REPO}/issues" ${ext}>Open an issue</a></dd>
</dl>`,
  },
};

const current = () => {
  const v = new URLSearchParams(location.search).get("v") ?? "a";
  return v in VARIANTS ? v : "a";
};

function apply(): void {
  const root = document.getElementById("lab");
  const card = document.getElementById("lab-about");
  const btn = document.getElementById("lab-about-btn");
  if (!root || !card || !btn) return void requestAnimationFrame(apply);
  const v = VARIANTS[current()];
  if (v.card) card.innerHTML = v.card;
  if (v.button) {
    btn.outerHTML = v.button;
    card.remove();
  }
  renderBar();
}

function renderBar(): void {
  const key = current();
  const bar = document.createElement("div");
  bar.className = "proto-bar";
  bar.innerHTML =
    `<strong>PROTOTYPE</strong> ` +
    Object.entries(VARIANTS)
      .map(([k, v]) => `<a href="?v=${k}" class="${k === key ? "on" : ""}">${v.name}</a>`)
      .join("") +
    `<span class="proto-note">${VARIANTS[key].note}</span>`;
  document.body.append(bar);
}

apply();
