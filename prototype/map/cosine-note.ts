// PROTOTYPE, throwaway. The strip that explains cosine between the flat map
// and the rings in variants E (side by side) and F (stacked). A small live
// diagram: two arrows from one point, the angle between them sweeping, and
// the cosine it gives; then three lines of text tying it to the two views.
import * as Phaser from "phaser";
import { COLOR, CSS, DIMS, KEPT, RANKED } from "./data";
import { type SceneData, setup, text } from "./common";

export const NOTE_H = 180;

export class CosineNote extends Phaser.Scene {
  constructor() {
    super("note");
  }

  create(data: SceneData) {
    const w = data.frame![2];
    setup(this, data, w, NOTE_H);
    this.add.rectangle(0, 0, w, NOTE_H, COLOR.surface).setOrigin(0).setStrokeStyle(1, COLOR.rule);

    // The diagram: the question's arrow fixed, a chunk's arrow swinging.
    const ox = 40;
    const oy = 140;
    const len = 110;
    const g = this.add.graphics();
    const readout = text(this, ox, 14, "", { size: 13, color: CSS.ink, mono: true });
    const state = { deg: 20 };
    const draw = () => {
      const a = Phaser.Math.DegToRad(state.deg);
      const cx = ox + Math.cos(a) * len;
      const cy = oy - Math.sin(a) * len;
      g.clear();
      g.lineStyle(3, COLOR.question).lineBetween(ox, oy, ox + len, oy);
      g.fillStyle(COLOR.question).fillTriangle(ox + len + 8, oy, ox + len - 2, oy - 5, ox + len - 2, oy + 5);
      g.lineStyle(3, COLOR.accent).lineBetween(ox, oy, cx, cy);
      g.fillStyle(COLOR.accent).fillCircle(cx, cy, 5);
      g.lineStyle(1.5, COLOR.muted).beginPath().arc(ox, oy, 34, -a, 0).strokePath();
      readout.setText(`angle ${Math.round(state.deg).toString().padStart(2)}°  →  cosine ${Math.cos(a).toFixed(2)}`);
    };
    draw();
    this.tweens.add({ targets: state, deg: 85, duration: 2600, yoyo: true, repeat: -1, hold: 600, repeatDelay: 600, ease: "Sine.easeInOut", onUpdate: draw });
    text(this, ox + len + 14, oy - 8, "question", { size: 11, color: CSS.question });

    const where = data.layout === "side" ? ["On the left", "On the right"] : ["Above", "Below"];
    const body = [
      `Cosine similarity compares directions. The embedder turns the question and every chunk into an arrow of ${DIMS} numbers; cosine is 1 when two arrows point the same way and 0 at right angles. That number is the score retrieval ranks by.`,
      `${where[0]}, the flat map squeezes those arrows onto the 2 directions where the chunks differ most, which keep ${Math.round(KEPT * 100)}% of how they differ, so nearness there is a hint, not the score: whatever the map leaves out can push a close-looking chunk far away.`,
      `${where[1]}, the rings drop the hint and draw the score itself: the nearer the centre, the higher the cosine. Scores for short texts sit low (here ${RANKED[RANKED.length - 1].score.toFixed(2)} to ${RANKED[0].score.toFixed(2)}); only the order matters.`,
    ];
    text(this, 300, 16, body.join("\n\n"), { size: 13, color: CSS.inkSoft, wrap: w - 330 });
  }
}
