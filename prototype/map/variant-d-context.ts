// PROTOTYPE, throwaway. Variant D, "What the model reads": no map at all.
// The perspective is the generator's: its context window.
// Before: the chunks sit on a shelf in document order, each bar as tall as
// its length. Two empty windows wait: with retrieval, and the model alone.
// After: the shelf re-sorts by score (score bars grow), a cutoff drops under
// the top 3, those blocks slide into the left window, the question drops
// into both, and each window types its answer.
import * as Phaser from "phaser";
import { ANSWER_WITH, ANSWER_WITHOUT, CHUNKS, COLOR, CSS, QUESTION, RANKED, TOP_K, isTop } from "./data";
import { type SceneData, setup, text } from "./common";

const SHELF = { x: 30, y: 70, w: 300 };
const ROW = 36;
const WIN = [
  { x: 390, y: 70, w: 270, h: 440, title: "With retrieval" },
  { x: 700, y: 70, w: 270, h: 440, title: "The model alone" },
];
const PX_PER_WORD = 1.3;
const blockH = (words: number) => Math.max(34, words * PX_PER_WORD);
const tokens = (words: number) => Math.round(words * 1.33);

export class Context extends Phaser.Scene {
  constructor() {
    super("D");
  }

  create(data: SceneData) {
    setup(this, data);
    const after = data.phase === "after";
    text(this, SHELF.x, 40, "The chunks", { size: 13, color: CSS.ink, bold: true });

    const rows = CHUNKS.map((c, i) => {
      const row = this.add.container(SHELF.x, SHELF.y + i * ROW);
      const bg = this.add.rectangle(0, 0, SHELF.w, ROW - 6, COLOR.surface).setOrigin(0).setStrokeStyle(1, COLOR.rule);
      const label = text(this, 8, 2, c.label, { size: 11, color: CSS.inkSoft });
      const bar = this.add.rectangle(8, 20, 0, 6, COLOR.question).setOrigin(0);
      const score = text(this, SHELF.w - 8, 2, "", { size: 11, color: CSS.muted, mono: true }).setOrigin(1, 0);
      row.add([bg, label, bar, score]);
      return { c, row, bg, label, bar, score };
    });

    const meters = WIN.map((w) => {
      this.add.rectangle(w.x, w.y, w.w, w.h, COLOR.surface).setOrigin(0).setStrokeStyle(1, COLOR.rule);
      text(this, w.x, w.y - 30, w.title, { size: 13, color: CSS.ink, bold: true });
      // The instructions are always there, at the top of the window.
      this.add.rectangle(w.x + 10, w.y + 10, w.w - 20, 24, COLOR.paper).setOrigin(0);
      text(this, w.x + 16, w.y + 14, "System: answer from the passages…", { size: 10, color: CSS.muted, mono: true });
      return text(this, w.x + w.w, w.y + w.h + 6, "~20 tokens of 40,960", { size: 11, color: CSS.muted, mono: true }).setOrigin(1, 0);
    });

    if (!after) {
      rows.forEach(({ row }, i) => this.tweens.add({ targets: row, x: { from: -320, to: SHELF.x }, delay: i * 50, duration: 500, ease: "Cubic.easeOut" }));
      text(this, 390, 560, "The model reads only what lands in its window. Ask the question to fill them.", { size: 13, color: CSS.muted, italic: true });
      return;
    }

    // 1. Score every chunk: bars grow.
    rows.forEach(({ c, bar, score }) => {
      this.tweens.add({ targets: bar, width: c.score * (SHELF.w - 16) * 1.9, duration: 700, ease: "Cubic.easeOut", onComplete: () => score.setText(c.score.toFixed(2)) });
    });

    // 2. Re-sort the shelf by score.
    this.time.delayedCall(900, () => {
      RANKED.forEach((c, rank) => this.tweens.add({ targets: rows[c.index].row, y: SHELF.y + rank * ROW, duration: 800, ease: "Cubic.easeInOut" }));
    });

    // 3. The cutoff, then the top 3 slide into the left window.
    const cutY = SHELF.y + TOP_K * ROW - 3;
    const cut = this.add.line(0, 0, SHELF.x - 10, cutY, SHELF.x + SHELF.w + 10, cutY, COLOR.accent).setOrigin(0).setLineWidth(2).setAlpha(0);
    const cutLabel = text(this, SHELF.x + SHELF.w + 14, cutY, `top ${TOP_K}`, { size: 11, color: CSS.accentDeep, bold: true }).setOrigin(0, 0.5).setAlpha(0);
    this.tweens.add({ targets: [cut, cutLabel], alpha: 1, delay: 1800, duration: 400 });
    rows.forEach((r) => {
      if (!isTop(r.c)) this.tweens.add({ targets: r.row, alpha: 0.45, delay: 1900, duration: 400 });
    });

    let y = WIN[0].y + 44;
    RANKED.slice(0, TOP_K).forEach((c, rank) => {
      const h = blockH(c.words);
      const block = this.add.container(SHELF.x, SHELF.y + rank * ROW).setAlpha(0).setDepth(5);
      block.add([
        this.add.rectangle(0, 0, WIN[0].w - 20, h, COLOR.accentWash).setOrigin(0).setStrokeStyle(1, COLOR.accent),
        text(this, 6, 4, `Passage ${rank + 1}: ${c.text}`, { size: 10, color: CSS.inkSoft, wrap: WIN[0].w - 34, maxLines: Math.max(1, Math.floor((h - 6) / 14)) }),
      ]);
      const ty = y;
      y += h + 6;
      this.tweens.chain({
        targets: block,
        delay: 2300 + rank * 450,
        tweens: [
          { alpha: 1, duration: 100 },
          { x: WIN[0].x + 10, y: ty, duration: 650, ease: "Cubic.easeInOut" },
        ],
      });
    });
    const usedWords = RANKED.slice(0, TOP_K).reduce((n, c) => n + c.words, 0);

    // 4. The question drops into both windows; the meters count up; the answers type.
    const qDelay = 2300 + TOP_K * 450 + 700;
    WIN.forEach((w, i) => {
      const top = i === 0 ? y : w.y + 44;
      const q = this.add.container(w.x + 10, -60).setDepth(6);
      const qt = text(this, 6, 5, `Question: ${QUESTION}`, { size: 10, color: "#FFFFFF", bold: true, wrap: w.w - 34 });
      q.add([this.add.rectangle(0, 0, w.w - 20, qt.height + 10, COLOR.question).setOrigin(0), qt]);
      this.tweens.add({ targets: q, y: top, delay: qDelay, duration: 600, ease: "Bounce.easeOut" });
      const total = 20 + tokens(10) + (i === 0 ? tokens(usedWords) : 0);
      const counter = { n: 20 };
      this.tweens.add({ targets: counter, n: total, delay: i === 0 ? 2300 : qDelay, duration: i === 0 ? qDelay - 2300 + 600 : 600, onUpdate: () => meters[i].setText(`~${Math.round(counter.n)} tokens of 40,960`) });

      const answer = text(this, w.x + 12, top + qt.height + 24, "", { size: 13, color: i === 0 ? CSS.accentDeep : CSS.muted, bold: i === 0, wrap: w.w - 24 });
      const full = `→ ${i === 0 ? ANSWER_WITH : ANSWER_WITHOUT}`;
      let n = 0;
      this.time.delayedCall(qDelay + 800, () => this.time.addEvent({ delay: 35, repeat: full.length - 1, callback: () => answer.setText(full.slice(0, ++n)) }));
    });
  }
}
