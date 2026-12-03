// PROTOTYPE, throwaway. Variant A, "Star map": the Lab's PCA map, animated.
// Before: the chunks settle onto the map and drift gently. After: the
// question flies in, lands where it projects, pulses, and draws a line to
// every chunk, thicker for a higher score; the top 3 light up and rank.
// One callout points at the map's lie: the chunk nearest the question on the
// map scores last.
import * as Phaser from "phaser";
import { CHUNKS, COLOR, CSS, DIMS, KEPT, MISLED, QUESTION, QUESTION_POINT, RANKED, isTop, mapRank, ordinal, scoreRank } from "./data";
import { type Box, H, W, type SceneData, boxOf, declutter, dotBox, dotTexture, linkHover, setup, text, tooltip, worldOf } from "./common";

const toX = (x: number) => W / 2 + x * 400;
const toY = (y: number) => H / 2 + 10 - y * 230;
const rankOf = (c: (typeof CHUNKS)[number]) => RANKED.indexOf(c) + 1;

export class StarMap extends Phaser.Scene {
  constructor() {
    super("A");
  }

  create(data: SceneData) {
    setup(this, data);
    const after = data.phase === "after";
    dotTexture(this);
    const tip = tooltip(this);

    // Axes, faint.
    const g = this.add.graphics().lineStyle(1, COLOR.rule, 1);
    g.lineBetween(60, toY(0), W - 60, toY(0)).lineBetween(toX(0), 50, toX(0), H - 40);
    const axis1 = text(this, W - 60, toY(0) - 18, "PCA axis 1", { size: 11, color: CSS.muted }).setOrigin(1, 0);
    const axis2 = text(this, toX(0) + 6, 50, "PCA axis 2", { size: 11, color: CSS.muted });
    text(this, 24, 18, `The flat map: each dot is a chunk, placed by meaning on 2 of ${DIMS} dimensions. Hover one to read it.`, { size: 13, color: CSS.muted });

    const qx = toX(QUESTION_POINT.x);
    const qy = toY(QUESTION_POINT.y);
    const qLabel = after ? text(this, qx - 12, qy - 12, `“${QUESTION}”`, { size: 13, color: CSS.question, bold: true, wrap: 170, align: "right" , backed: true }).setOrigin(1, 1).setDepth(20).setAlpha(0) : null;
    const liar = MISLED;
    const near = mapRank(liar) === 1 ? "Nearest to the question on the map" : `${ordinal(mapRank(liar))} nearest on the map`;
    const noteText = `${near}, yet ${ordinal(scoreRank(liar))} by score (${liar.score.toFixed(2)}).\nThese 2 axes keep ${Math.round(KEPT * 100)}% of how the chunks differ, out of ${DIMS} dimensions: trust the score.`;
    const note = after
      ? text(this, Math.min(toX(liar.x) + 30, W - 340), Math.min(toY(liar.y) + 90, H - 60), noteText, { size: 12, color: CSS.ink, italic: true, backed: true, wrap: 320 }).setAlpha(0).setDepth(30)
      : null;

    const dots = CHUNKS.map((c, i) => {
      const x = toX(c.x);
      const y = toY(c.y);
      const top = after && isTop(c);
      const dot = this.add.circle(x, y, 6, COLOR.inkSoft).setDepth(10);
      // Measure the label with the text it ends on, so it is placed once.
      const label = text(this, x + (top ? 17 : 11), y - 8, after ? `${top ? `${rankOf(c)}. ` : ""}${c.label}  ${c.score.toFixed(2)}` : c.label, { size: 12, color: CSS.inkSoft, bold: top , backed: true }).setDepth(10);
      dot.setInteractive(new Phaser.Geom.Circle(6, 6, 12), Phaser.Geom.Circle.Contains);
      dot.on("pointerover", (p: Phaser.Input.Pointer) => {
        const w = worldOf(this, p);
        tip.show(w.x, w.y, `#${c.index + 1} ${c.label}${after ? `  ·  score ${c.score.toFixed(2)}` : ""}\n\n${c.text}`);
        this.game.events.emit("hl", c.index);
      });
      dot.on("pointerout", () => {
        tip.hide();
        this.game.events.emit("hl", -1);
      });
      return { c, dot, label, x, y, i };
    });
    linkHover(this, (i) => dots[i].dot);

    // Keep labels off each other, the dots, the question and the callout.
    const fixed: Box[] = [...dots.map((d) => dotBox(d.x, d.y, d.c && after && isTop(d.c) ? 11 : 7)), boxOf(axis1), boxOf(axis2)];
    if (qLabel) fixed.push(boxOf(qLabel), dotBox(qx, qy, 10));
    if (note) fixed.push(boxOf(note));
    const dy = declutter(dots.map((d) => boxOf(d.label)), fixed);
    const leaders = this.add.graphics().setDepth(9).lineStyle(1, COLOR.muted, 0.6);
    dots.forEach((d, i) => {
      d.label.y += dy[i];
      if (Math.abs(dy[i]) > 5) leaders.lineBetween(d.x + 6, d.y, d.label.x - 2, d.label.y + d.label.height / 2);
      if (after) d.label.setText(d.c.label).setFontStyle("normal");
    });

    if (!after) {
      dots.forEach(({ dot, label }, i) => {
        dot.setScale(0);
        label.setAlpha(0);
        this.tweens.add({ targets: dot, scale: 1, delay: 120 + i * 70, duration: 500, ease: "Back.easeOut" });
        this.tweens.add({ targets: label, alpha: 1, delay: 300 + i * 70, duration: 400 });
      });
      text(this, W / 2, H - 28, "Ask the question to see where it lands.", { size: 13, color: CSS.muted, italic: true }).setOrigin(0.5);
      return;
    }

    // The question flies in from the top edge, with a trail.
    const q = this.add.circle(W / 2 - 100, -20, 8, COLOR.question).setDepth(20);
    const trail = this.add.particles(0, 0, "dot", { follow: q, lifespan: 500, speed: 10, scale: { start: 1.1, end: 0 }, alpha: { start: 0.6, end: 0 }, tint: COLOR.question, frequency: 16 }).setDepth(19);
    this.tweens.add({
      targets: q,
      x: qx,
      y: qy,
      duration: 1100,
      ease: "Cubic.easeInOut",
      onComplete: () => {
        trail.stop();
        this.tweens.add({ targets: qLabel, alpha: 1, duration: 300 });
        for (let r = 0; r < 3; r++) {
          const ring = this.add.circle(qx, qy, 8).setStrokeStyle(2, COLOR.question).setDepth(5);
          this.tweens.add({ targets: ring, scale: 12, alpha: 0, delay: r * 250, duration: 1200, ease: "Cubic.easeOut", onComplete: () => ring.destroy() });
        }
        this.drawLines(qx, qy, dots, note!);
      },
    });
  }

  drawLines(qx: number, qy: number, dots: { c: (typeof CHUNKS)[number]; dot: Phaser.GameObjects.Arc; label: Phaser.GameObjects.Text; x: number; y: number }[], note: Phaser.GameObjects.Text) {
    // One line per chunk, in rank order, weight and colour by score.
    RANKED.forEach((c, rank) => {
      const d = dots[c.index];
      const top = isTop(c);
      const line = this.add.line(0, 0, qx, qy, qx, qy, top ? COLOR.accent : COLOR.question).setOrigin(0).setLineWidth(top ? 3 : 0.6 + c.score * 5).setAlpha(top ? 0.9 : 0.15 + c.score).setDepth(4);
      const p = { t: 0 };
      this.tweens.add({
        targets: p,
        t: 1,
        delay: 500 + rank * 140,
        duration: 450,
        ease: "Quad.easeOut",
        onUpdate: () => line.setTo(qx, qy, qx + (d.x - qx) * p.t, qy + (d.y - qy) * p.t),
        onComplete: () => {
          if (top) {
            d.dot.setFillStyle(COLOR.accent);
            this.tweens.add({ targets: d.dot, scale: 1.7, duration: 350, ease: "Back.easeOut" });
            d.label.setColor(CSS.accentDeep).setFontStyle("bold").setText(`${rank + 1}. ${c.label}  ${c.score.toFixed(2)}`);
          } else {
            this.tweens.add({ targets: [d.dot, d.label], alpha: 0.5, duration: 400 });
            d.label.setText(`${c.label}  ${c.score.toFixed(2)}`);
          }
        },
      });
    });

    // The callout: nearest on the map, last by score.
    const liar = dots[MISLED.index];
    const arrow = this.add.line(0, 0, note.x - 2, note.y + 4, liar.x + 5, liar.y + 6, COLOR.ink).setOrigin(0).setAlpha(0).setDepth(30);
    this.tweens.add({ targets: [note, arrow], alpha: 1, delay: 500 + RANKED.length * 140 + 600, duration: 500 });
  }
}
