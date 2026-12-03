// PROTOTYPE, throwaway. Variant B, "Rings": the map re-centres on the question.
// Before: the same PCA map as A. After: the question slides to the centre
// and every chunk moves to a ring set by its real score (distance = how
// unlike the question it is), keeping its direction from the map. A ghost
// stays where the map had put it, joined by a thread, so the reader sees how
// much the flat map distorted. A dashed ring marks the top-3 cutoff.
import * as Phaser from "phaser";
import { CHUNKS, COLOR, CSS, QUESTION, QUESTION_POINT, RANKED, TOP_K, isTop } from "./data";
import { type Box, H, W, type SceneData, boxOf, dashedCircle, declutter, dotBox, linkHover, setup, text, tooltip, worldOf } from "./common";

const toX = (x: number) => W / 2 + x * 400;
const toY = (y: number) => H / 2 + 10 - y * 230;
const CX = W / 2;
const CY = H / 2 + 20;
/** Score 0.5 sits next to the centre, score 0 on the outer ring. */
const radius = (score: number) => 30 + ((0.5 - score) / 0.5) * 230;

export class Rings extends Phaser.Scene {
  constructor() {
    super("B");
  }

  create(data: SceneData) {
    setup(this, data);
    const after = data.phase === "after";
    const tip = tooltip(this);
    const header = text(this, 24, 18, "The flat map again: placed by PCA, two of 384 dimensions.", { size: 13, color: CSS.muted });

    const qx = toX(QUESTION_POINT.x);
    const qy = toY(QUESTION_POINT.y);
    const cut = (RANKED[TOP_K - 1].score + RANKED[TOP_K].score) / 2;

    // Where each chunk ends up: its direction from the question on the map, its distance from its score.
    const ends = CHUNKS.map((c) => {
      const angle = Math.atan2(toY(c.y) - qy, toX(c.x) - qx);
      return { angle, x: CX + Math.cos(angle) * radius(c.score), y: CY + Math.sin(angle) * radius(c.score), right: Math.cos(angle) >= 0 };
    });

    // Fixed furniture for the after view, created first so labels can avoid it.
    const ringLabels = after ? [0.4, 0.3, 0.2, 0.1, 0].map((s) => text(this, CX, CY - radius(s) - 2, `cosine ${s.toFixed(1)}`, { size: 10, color: CSS.muted, mono: true }).setOrigin(0.5, 1).setAlpha(0)) : [];
    const cutAngle = Math.PI * 0.3;
    const cutLabel = after ? text(this, CX + Math.cos(cutAngle) * radius(cut) + 8, CY + Math.sin(cutAngle) * radius(cut), `top ${TOP_K}: what the model will read`, { size: 12, color: CSS.accentDeep, bold: true }).setAlpha(0) : null;
    const qLabel = after ? text(this, CX, CY - 14, `“${QUESTION}”`, { size: 12, color: CSS.question, bold: true, wrap: 150, align: "center", backed: true }).setOrigin(0.5, 1).setAlpha(0).setDepth(21) : null;

    const dots = CHUNKS.map((c, i) => {
      const x = toX(c.x);
      const y = toY(c.y);
      const dot = this.add.circle(x, y, 6, COLOR.inkSoft).setDepth(10);
      const label = text(this, x + 11, y - 8, c.label, { size: 12 , backed: true }).setDepth(10);
      dot.setInteractive(new Phaser.Geom.Circle(6, 6, 12), Phaser.Geom.Circle.Contains);
      dot.on("pointerover", (p: Phaser.Input.Pointer) => {
        const w = worldOf(this, p);
        tip.show(w.x, w.y, `#${c.index + 1} ${c.label}  ·  score ${c.score.toFixed(2)}\n\n${c.text}`);
        this.game.events.emit("hl", c.index);
      });
      dot.on("pointerout", () => {
        tip.hide();
        this.game.events.emit("hl", -1);
      });
      return { c, dot, label, x, y, e: ends[i] };
    });
    linkHover(this, (i) => dots[i].dot);

    // Flat-map labels, kept apart.
    const flatDy = declutter(dots.map((d) => boxOf(d.label)), [...dots.map((d) => dotBox(d.x, d.y)), dotBox(qx, qy, 10)]);
    dots.forEach((d, i) => (d.label.y += flatDy[i]));

    if (!after) {
      dots.forEach(({ dot }, i) => this.tweens.add({ targets: dot, scale: { from: 0, to: 1 }, delay: i * 60, duration: 400, ease: "Back.easeOut" }));
      text(this, W / 2, H - 28, "Ask the question: the map will re-centre on it.", { size: 13, color: CSS.muted, italic: true }).setOrigin(0.5);
      return;
    }

    // Ring labels: measured with their final text at their final place, then kept apart.
    const finals = dots.map((d) => {
      const top = isTop(d.c);
      const probe = text(this, d.e.x + (d.e.right ? 1 : -1) * (top ? 15 : 11), d.e.y - 8, `${d.c.label}  ${d.c.score.toFixed(2)}`, { size: 12, bold: top , backed: true }).setOrigin(d.e.right ? 0 : 1, 0);
      const b = boxOf(probe);
      probe.destroy();
      return b;
    });
    const fixed: Box[] = [...dots.map((d) => dotBox(d.e.x, d.e.y, isTop(d.c) ? 11 : 7)), dotBox(CX, CY, 11), ...ringLabels.map(boxOf), boxOf(cutLabel!), boxOf(qLabel!)];
    const ringDy = declutter(finals, fixed);

    // Rings, faded in once the question is centred.
    const rings = this.add.graphics().setAlpha(0).setDepth(1);
    rings.lineStyle(1, COLOR.rule, 1);
    for (const s of [0.4, 0.3, 0.2, 0.1, 0]) rings.strokeCircle(CX, CY, radius(s));
    const cutRing = this.add.graphics().setAlpha(0).setDepth(2).lineStyle(2, COLOR.accent, 1);
    dashedCircle(cutRing, CX, CY, radius(cut), 64);

    const q = this.add.circle(qx, qy, 9, COLOR.question).setDepth(20).setScale(0);
    this.tweens.add({ targets: q, scale: 1, duration: 400, ease: "Back.easeOut" });
    const ghosts = this.add.graphics().setDepth(3);
    const leaders = this.add.graphics().setDepth(9).lineStyle(1, COLOR.muted, 0.6);

    this.time.delayedCall(700, () => {
      header.setText("Re-centred on the question: distance from the centre is now the real score. Faint dots: where the flat map had put each chunk.");
      this.tweens.add({ targets: q, x: CX, y: CY, duration: 900, ease: "Cubic.easeInOut" });
      this.tweens.add({ targets: [rings, ...ringLabels], alpha: 1, delay: 600, duration: 600 });

      dots.forEach(({ c, dot, label, e }, i) => {
        // Where the map put it, relative to where the map put the question, re-centred.
        const mx = CX + (dot.x - qx);
        const my = CY + (dot.y - qy);
        const top = isTop(c);
        const settle = { delay: 300 + i * 60, duration: 1100, ease: "Sine.easeInOut" };
        this.tweens.chain({
          targets: dot,
          tweens: [
            { x: mx, y: my, duration: 900, ease: "Cubic.easeInOut" },
            {
              x: e.x,
              y: e.y,
              ...settle,
              onStart: () => {
                ghosts.fillStyle(COLOR.inkSoft, 0.18).fillCircle(mx, my, 5);
                const thread = this.add.line(0, 0, mx, my, mx, my, COLOR.muted).setOrigin(0).setAlpha(0.3).setDepth(3);
                const p = { t: 0 };
                this.tweens.add({ targets: p, t: 1, ...settle, delay: 0, onUpdate: () => thread.setTo(mx, my, mx + (e.x - mx) * p.t, my + (e.y - my) * p.t) });
              },
              onComplete: () => {
                if (top) {
                  dot.setFillStyle(COLOR.accent);
                  this.tweens.add({ targets: dot, scale: 1.6, duration: 300, ease: "Back.easeOut" });
                } else dot.setAlpha(0.6);
              },
            },
          ],
        });
        // The label travels with its dot, so every dot stays named, and settles beside it on its ring.
        const f = finals[i];
        this.tweens.chain({
          targets: label,
          tweens: [
            { x: label.x + (mx - dot.x), y: label.y + (my - dot.y), duration: 900, ease: "Cubic.easeInOut" },
            {
              x: f.x,
              y: f.y + ringDy[i],
              alpha: top ? 1 : 0.75,
              ...settle,
              onStart: () => label.setText(`${c.label}  ${c.score.toFixed(2)}`),
              onComplete: () => {
                if (top) label.setColor(CSS.accentDeep).setFontStyle("bold");
                if (Math.abs(ringDy[i]) > 5) leaders.lineBetween(e.x, e.y, e.right ? f.x - 2 : f.x + f.w + 2, f.y + ringDy[i] + f.h / 2);
              },
            },
          ],
        });
      });

      this.tweens.add({ targets: [cutRing, cutLabel, qLabel], alpha: 1, delay: 900 + 300 + CHUNKS.length * 60 + 1100, duration: 600 });
    });
  }
}
