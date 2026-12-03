// PROTOTYPE, throwaway. Small helpers the variants share: crisp rendering,
// text, hover cards, label de-cluttering. Layout is NOT shared: each variant
// owns its own.
//
// Crispness: the game's canvas is sized in device pixels (main.ts sets the
// render scale RS = device pixels per world unit) and each scene's camera
// zooms by RS, so the browser never stretches the canvas and text textures
// are drawn at the same RS. A canvas stretched by CSS is what made text and
// dots blurry, worse on anything at a fractional position.
import * as Phaser from "phaser";
import { COLOR, CSS, FONT, MONO } from "./data";

export type Phase = "before" | "after";
/** frame: where the scene sits in the game, in world units: [x, y, w, h]. */
export type SceneData = { phase: Phase; frame?: [number, number, number, number]; layout?: "side" | "stack" };

export const W = 1000;
export const H = 620;

let RS = 2;
export const setRenderScale = (r: number) => {
  RS = r;
};

/** Points the scene's camera at its frame of the canvas, zoomed to device pixels. */
export function setup(scene: Phaser.Scene, data: SceneData, w = W, h = H) {
  const f = data.frame ?? [0, 0, w, h];
  scene.cameras.main.setViewport(f[0] * RS, f[1] * RS, f[2] * RS, f[3] * RS).setZoom(RS).centerOn(w / 2, h / 2);
}

/** The pointer's place in this scene's world. */
export const worldOf = (scene: Phaser.Scene, p: Phaser.Input.Pointer) => scene.cameras.main.getWorldPoint(p.x, p.y);

export function text(scene: Phaser.Scene, x: number, y: number, s: string, opts: { size?: number; color?: string; mono?: boolean; bold?: boolean; italic?: boolean; wrap?: number; align?: string; maxLines?: number; backed?: boolean } = {}) {
  return scene.add.text(x, y, s, {
    fontFamily: opts.mono ? MONO : FONT,
    fontSize: `${opts.size ?? 13}px`,
    fontStyle: [opts.italic ? "italic" : "", opts.bold ? "bold" : ""].join(" ").trim() || "normal",
    color: opts.color ?? CSS.inkSoft,
    align: opts.align ?? "left",
    wordWrap: opts.wrap ? { width: opts.wrap } : undefined,
    maxLines: opts.maxLines,
    // A label over lines: a faint paper backing keeps it readable.
    backgroundColor: opts.backed ? "rgba(246,244,239,0.85)" : undefined,
    padding: opts.backed ? { x: 2, y: 1 } : undefined,
    resolution: RS,
  });
}

/** An 8-pixel white dot texture, tinted for particles. */
export function dotTexture(scene: Phaser.Scene) {
  if (scene.textures.exists("dot")) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  g.fillStyle(0xffffff, 1).fillCircle(4, 4, 4);
  g.generateTexture("dot", 8, 8);
  g.destroy();
}

/** A dashed circle, drawn as arcs. */
export function dashedCircle(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, dashes = 48) {
  const step = (Math.PI * 2) / dashes;
  for (let i = 0; i < dashes; i += 2) {
    g.beginPath();
    g.arc(x, y, r, i * step, (i + 1) * step);
    g.strokePath();
  }
}

/** A hover card for a chunk; call show/hide from pointer events. */
export function tooltip(scene: Phaser.Scene, w = W, h = H) {
  const box = scene.add.container(0, 0).setDepth(1000).setVisible(false);
  const bg = scene.add.graphics();
  const t = text(scene, 10, 8, "", { size: 12, color: CSS.ink, wrap: 260 });
  box.add([bg, t]);
  return {
    show(x: number, y: number, s: string) {
      t.setText(s);
      const bw = t.width + 20;
      const bh = t.height + 16;
      bg.clear().fillStyle(0xffffff, 0.97).fillRoundedRect(0, 0, bw, bh, 6).lineStyle(1, COLOR.rule).strokeRoundedRect(0, 0, bw, bh, 6);
      box.setPosition(Math.min(x + 14, w - bw - 6), Math.min(y + 14, h - bh - 6)).setVisible(true);
    },
    hide() {
      box.setVisible(false);
    },
  };
}

/**
 * Hovering a chunk in one scene rings the same chunk in every scene of the
 * game (the side-by-side and stacked views). `at` says where chunk i is now.
 */
export function linkHover(scene: Phaser.Scene, at: (i: number) => { x: number; y: number }) {
  const ring = scene.add.circle(0, 0, 14).setStrokeStyle(2.5, COLOR.question).setVisible(false).setDepth(50);
  const on = (i: number) => {
    ring.setVisible(i >= 0);
    if (i >= 0) ring.setPosition(at(i).x, at(i).y);
  };
  scene.game.events.on("hl", on);
  scene.events.once("shutdown", () => scene.game.events.off("hl", on));
}

export type Box = { x: number; y: number; w: number; h: number };
const PAD = 3;
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + PAD && b.x < a.x + a.w + PAD && a.y < b.y + b.h + PAD && b.y < a.y + a.h + PAD;
export const boxOf = (o: Phaser.GameObjects.Text) => {
  const b = o.getBounds();
  return { x: b.x, y: b.y, w: b.width, h: b.height };
};
export const dotBox = (x: number, y: number, r = 7): Box => ({ x: x - r, y: y - r, w: r * 2, h: r * 2 });

/**
 * Nudges labels up or down, nearest first, until none overlaps a fixed box
 * or a label already placed. Returns each label's vertical offset.
 */
export function declutter(labels: Box[], fixed: Box[] = []): number[] {
  const placed = [...fixed];
  const dy = labels.map(() => 0);
  const order = labels.map((_, i) => i).sort((a, b) => labels[a].y - labels[b].y);
  for (const i of order) {
    let chosen = labels[i];
    for (let k = 0; k < 60; k++) {
      const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3;
      const c = { ...labels[i], y: labels[i].y + off };
      if (!placed.some((p) => overlaps(p, c))) {
        dy[i] = off;
        chosen = c;
        break;
      }
    }
    placed.push(chosen);
  }
  return dy;
}
