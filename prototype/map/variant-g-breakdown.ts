// PROTOTYPE, throwaway. Variant G, "Why the map and the score disagree".
// Each chunk's distance to the question, squared, as a bar. Squared
// distances add up axis by axis (Pythagoras), so a bar splits cleanly into
// the part the map's two axes show and the part the other dimensions hold.
// Before: only the map's part, rows in the order the map suggests.
// After: the hidden part grows in, the rows re-sort into the score's order
// (for unit vectors, distance² = 2 − 2 × cosine), and the top 3 light up.
import * as Phaser from "phaser";
import { BY_MAP, CHUNKS, COLOR, CSS, DIMS, KEPT, RANKED, TOP_K, isTop, mapRank, ordinal } from "./data";
import { W, type SceneData, setup, text } from "./common";

const TOP = 120;
const ROW = 34;
const BAR_X = 250;
const MAX = Math.ceil(Math.max(...CHUNKS.map((c) => c.total)) * 2) / 2;
const PX = (W - BAR_X - 190) / MAX;

export class Breakdown extends Phaser.Scene {
  constructor() {
    super("G");
  }

  create(data: SceneData) {
    setup(this, data);
    const after = data.phase === "after";
    const header = text(this, 24, 18, "", { size: 15, color: CSS.ink, bold: true });
    const sub = text(this, 24, 42, "", { size: 13, color: CSS.muted, wrap: W - 48 });

    // Scale: faint lines every 0.5 of squared distance.
    const grid = this.add.graphics().lineStyle(1, COLOR.rule, 1);
    for (let v = 0; v <= MAX + 1e-9; v += 0.5) {
      grid.lineBetween(BAR_X + v * PX, TOP - 10, BAR_X + v * PX, TOP + CHUNKS.length * ROW);
      text(this, BAR_X + v * PX, TOP - 26, v.toFixed(1), { size: 10, color: CSS.muted, mono: true }).setOrigin(0.5, 0);
    }
    text(this, BAR_X - 8, TOP - 26, "distance²", { size: 10, color: CSS.muted, mono: true }).setOrigin(1, 0);

    // Legend.
    this.add.rectangle(W - 290, 84, 14, 10, COLOR.question).setOrigin(0, 0.5);
    text(this, W - 270, 77, "on the map (2 axes)", { size: 11, color: CSS.inkSoft });
    const legendHidden = [this.add.rectangle(W - 150, 84, 14, 10, COLOR.question, 0.22).setOrigin(0, 0.5), text(this, W - 130, 77, `the other ${DIMS - 2}`, { size: 11, color: CSS.inkSoft })];
    legendHidden.forEach((o) => o.setAlpha(after ? 0 : 0.25));

    const rows = CHUNKS.map((c) => {
      const row = this.add.container(0, TOP + (mapRank(c) - 1) * ROW);
      const label = text(this, 24, 6, c.label, { size: 12, color: CSS.inkSoft });
      const solid = this.add.rectangle(BAR_X, 8, c.shown * PX, 16, COLOR.question).setOrigin(0);
      const hidden = this.add.rectangle(BAR_X + c.shown * PX, 8, 0, 16, COLOR.question, 0.22).setOrigin(0);
      const right = text(this, W - 180, 6, `map: ${ordinal(mapRank(c))} nearest`, { size: 11, color: CSS.muted, mono: true });
      row.add([label, solid, hidden, right]);
      return { c, row, label, solid, hidden, right };
    });

    if (!after) {
      header.setText("The order the map suggests");
      sub.setText(`Each bar is a chunk's distance to the question on the map, squared: only the 2 axes the map draws, which keep ${Math.round(KEPT * 100)}% of how the chunks differ. Nearest first.`);
      rows.forEach(({ solid, c }, i) => this.tweens.add({ targets: solid, width: { from: 0, to: c.shown * PX }, delay: i * 50, duration: 500, ease: "Cubic.easeOut" }));
      return;
    }

    header.setText("Now add the dimensions the map leaves out");
    sub.setText(`The pale part is distance the map can't show: the other ${DIMS - 2} dimensions. Squared distances add up axis by axis, so the whole bar is the true distance², which is 2 − 2 × cosine: shortest bar, highest score.`);

    // 1. The hidden part grows in, nearest-on-the-map first.
    BY_MAP.forEach((c, i) => {
      const r = rows[c.index];
      this.tweens.add({ targets: r.hidden, width: (c.total - c.shown) * PX, delay: 300 + i * 90, duration: 700, ease: "Cubic.easeOut" });
    });
    this.tweens.add({ targets: legendHidden, alpha: 1, delay: 300, duration: 400 });

    // 2. The rows re-sort into the score's order.
    const sortAt = 300 + BY_MAP.length * 90 + 900;
    RANKED.forEach((c, rank) => {
      const r = rows[c.index];
      this.tweens.add({
        targets: r.row,
        y: TOP + rank * ROW,
        delay: sortAt,
        duration: 900,
        ease: "Cubic.easeInOut",
        onStart: () => {
          const moved = mapRank(c) - (rank + 1);
          r.right.setText(`score ${c.score.toFixed(2)}  ${moved === 0 ? "=" : moved > 0 ? `▲${moved}` : `▼${-moved}`}`);
        },
        onComplete: () => {
          if (isTop(c)) {
            r.label.setColor(CSS.accentDeep).setFontStyle("bold").setText(`${rank + 1}. ${c.label}`);
            r.solid.setFillStyle(COLOR.accent);
            r.hidden.setFillStyle(COLOR.accent, 0.25);
            r.right.setColor(CSS.accentDeep);
          } else r.row.setAlpha(0.7);
        },
      });
    });

    // 3. The cutoff under the top 3.
    const cutY = TOP + TOP_K * ROW - 1;
    const cut = this.add.line(0, 0, 16, cutY, W - 16, cutY, COLOR.accent).setOrigin(0).setLineWidth(2).setAlpha(0);
    const cutLabel = text(this, BAR_X + MAX * PX - 6, cutY + 3, `top ${TOP_K}: what the model will read`, { size: 11, color: CSS.accentDeep, bold: true }).setOrigin(1, 0).setAlpha(0);
    this.tweens.add({ targets: [cut, cutLabel], alpha: 1, delay: sortAt + 1000, duration: 400 });
  }
}
