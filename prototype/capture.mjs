// PROTOTYPE, throwaway. Renders a map-prototype view to a GIF and an MP4,
// frame by frame, for the blog post.
//
//   make prototype                       (in another terminal: serves the page)
//   node prototype/capture.mjs B         (writes prototype/map/gifs/B.gif, B.mp4, B-review.mp4, B-sheet.png)
//
// Options: --fps 25  --scale 1 (2 for a canvas twice the size)
//          --before 2.6 --after 7.4 (seconds of each phase; defaults per view below)
//          --out prototype/map/gifs  --url http://localhost:8001/map/
//
// It opens the page in headless Chromium in capture mode (?capture=1), where
// the game runs on a fake clock that only moves when asked: each frame is the
// game exactly 1/fps of a second later, so the GIF plays at the exact speed
// and drops nothing, however slow the machine. The page plays "before" and
// then "after"; the last seconds of each are the hold. ffmpeg joins the
// frames. B-sheet.png shows one frame every half second, timed, for checking
// pacing without playing it.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

/** Seconds of each phase per view: the animation, then a hold on its end state. */
const TIMING = {
  A: { before: 2.8, after: 7.5 },
  B: { before: 2.6, after: 7.4 },
  C: { before: 6.0, after: 8.0 },
  D: { before: 2.0, after: 8.0 },
  E: { before: 2.8, after: 7.5 },
  F: { before: 2.8, after: 7.5 },
  G: { before: 2.4, after: 8.0 },
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    fps: { type: "string", default: "25" },
    scale: { type: "string", default: "1" },
    before: { type: "string" },
    after: { type: "string" },
    out: { type: "string", default: "prototype/map/gifs" },
    url: { type: "string", default: "http://localhost:8001/map/" },
  },
});
const view = (positionals[0] ?? "").toUpperCase();
if (!(view in TIMING)) {
  console.error(`Usage: node prototype/capture.mjs <${Object.keys(TIMING).join("|")}> [--fps 25] [--scale 1] [--before s] [--after s] [--out dir]`);
  process.exit(2);
}
const fps = Number(values.fps);
const plan = [
  ["before", Number(values.before ?? TIMING[view].before)],
  ["after", Number(values.after ?? TIMING[view].after)],
];
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const frames = mkdtempSync(join(tmpdir(), `capture-${view}-`));

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const url = `${values.url}?${new URLSearchParams({ variant: view, phase: "before", capture: "1", scale: values.scale })}`;
  try {
    await page.goto(url);
  } catch {
    console.error(`Couldn't open ${values.url}. Is \`make prototype\` running?`);
    process.exit(1);
  }
  await page.waitForFunction(() => "cap" in window);
  let n = 0;
  for (const [phase, seconds] of plan) {
    if (phase !== "before") await page.evaluate((p) => window.cap.phase(p), phase);
    for (let i = 0; i < Math.round(seconds * fps); i++) {
      const data = await page.evaluate((ms) => window.cap.frame(ms), 1000 / fps);
      writeFileSync(join(frames, `f${String(n++).padStart(4, "0")}.png`), Buffer.from(data.split(",")[1], "base64"));
    }
  }
  console.log(`${n} frames at ${fps} fps (${(n / fps).toFixed(1)} s): ${plan.map(([p, s]) => `${p} ${s} s`).join(", ")}`);
} finally {
  await browser.close();
}

const ff = (...args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-framerate", String(fps), "-i", join(frames, "f%04d.png"), ...args]);
// One palette for the whole GIF, no dithering: the views are flat colours, and dither speckles them.
ff("-vf", "split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none", "-loop", "0", join(out, `${view}.gif`));
ff("-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "slow", "-movflags", "+faststart", join(out, `${view}.mp4`));
// The review copy: the MP4 with a running clock (seconds.hundredths and frame number) and the phase in the corner,
// so "the slide at 3.5 s is too fast" points at an exact moment.
const beforeFrames = Math.round(plan[0][1] * fps);
const stamp = "fontsize=22:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=8";
ff(
  "-vf",
  [
    `drawtext=text='%{eif\\:n/${fps}\\:d}.%{eif\\:mod(n*100/${fps}\\,100)\\:d\\:2} s   frame %{eif\\:n\\:d\\:3}':x=w-tw-16:y=16:${stamp}`,
    `drawtext=text='before':x=w-tw-16:y=56:enable='lt(n\\,${beforeFrames})':${stamp}`,
    `drawtext=text='after':x=w-tw-16:y=56:enable='gte(n\\,${beforeFrames})':${stamp}`,
  ].join(","),
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "slow", "-movflags", "+faststart",
  join(out, `${view}-review.mp4`),
);
// The contact sheet: a frame every half second, stamped with its time.
const every = Math.max(1, Math.round(fps / 2));
ff("-vf", `select='not(mod(n\\,${every}))',drawtext=text='%{eif\\:n*${every}/${fps}\\:d}.%{eif\\:mod(n*${every}*10/${fps}\\,10)\\:d}s':x=8:y=8:fontsize=28:fontcolor=black:box=1:boxcolor=white@0.8,scale=400:-1,tile=4x${Math.ceil(statFrames() / every / 4)}`, "-frames:v", "1", "-fps_mode", "passthrough", join(out, `${view}-sheet.png`));
rmSync(frames, { recursive: true, force: true });

for (const f of [`${view}.gif`, `${view}.mp4`, `${view}-review.mp4`, `${view}-sheet.png`]) console.log(`${join(out, f)}  ${(statSync(join(out, f)).size / 1024).toFixed(0)} KB`);

function statFrames() {
  return plan.reduce((s, [, sec]) => s + Math.round(sec * fps), 0);
}
