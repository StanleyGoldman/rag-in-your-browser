// PROTOTYPE, throwaway. Variant C, "Pipeline": the whole RAG run as one
// machine, left to right, with the map as one station on it.
// Before (indexing): the document is cut into chunk tiles, each tile goes
// through the embedder and comes out a dot on a small map.
// After (a question): the question takes the same embedder, lands on the
// map, the top 3 tiles ride to the prompt, and the generator types the answer.
import * as Phaser from "phaser";
import { ANSWER_WITH, CHUNKS, COLOR, CSS, QUESTION, QUESTION_POINT, TOP, TOP_K } from "./data";
import { H, type SceneData, setup, text } from "./common";

const DOC = { x: 30, y: 90, w: 120, h: 170 };
const TILES = { x: 190, y: 70 };
const EMB = { x: 360, y: 150, w: 130, h: 90 };
const MAP = { x: 540, y: 60, w: 240, h: 260 };
const PROMPT = { x: 820, y: 60, w: 160, h: 260 };
const GEN = { x: 820, y: 400, w: 160, h: 80 };

// The same one-scale map as A and B (x ±400, y ±230 world units), shrunk into the box.
const K = Math.min((MAP.w / 2 - 14) / 400, (MAP.h / 2 - 14) / 230);
const mapX = (x: number) => MAP.x + MAP.w / 2 + x * 400 * K;
const mapY = (y: number) => MAP.y + MAP.h / 2 - y * 230 * K;
const tileY = (i: number) => TILES.y + i * 22;

export class Pipeline extends Phaser.Scene {
  constructor() {
    super("C");
  }

  box(b: { x: number; y: number; w: number; h: number }, title: string, sub: string, fill: number = COLOR.surface) {
    this.add.rectangle(b.x, b.y, b.w, b.h, fill).setOrigin(0).setStrokeStyle(1, COLOR.rule);
    text(this, b.x + 8, b.y - 20, title, { size: 12, color: CSS.ink, bold: true });
    if (sub) text(this, b.x + 8, b.y + b.h + 4, sub, { size: 10, color: CSS.muted, mono: true });
  }

  create(data: SceneData) {
    setup(this, data);
    const after = data.phase === "after";
    const fast = after; // indexing already happened: show its end state at once

    this.box(DOC, "1. Your text", "13 chunks, ~30 words");
    for (let i = 0; i < 9; i++) this.add.rectangle(DOC.x + 12, DOC.y + 18 + i * 16, DOC.w - 24 - (i % 3) * 12, 4, COLOR.rule).setOrigin(0);
    this.box(EMB, "2. Embedder", "all-MiniLM-L6-v2\n→ 384 numbers", COLOR.paper);
    const gear = this.add.star(EMB.x + EMB.w / 2, EMB.y + EMB.h / 2, 8, 14, 24, COLOR.muted);
    this.box(MAP, "3. The map", "");
    this.box(PROMPT, "4. Prompt", `top ${TOP_K} chunks + question`);
    this.box(GEN, "5. Generator", "Qwen3 0.6B", COLOR.paper);

    const tiles = CHUNKS.map((c, i) => {
      const t = this.add.container(TILES.x, tileY(i));
      t.add([this.add.rectangle(0, 0, 140, 18, COLOR.surface).setOrigin(0).setStrokeStyle(1, COLOR.inkSoft), text(this, 5, 2, c.label, { size: 10, color: CSS.inkSoft })]);
      return t;
    });
    const dots = CHUNKS.map((c) => this.add.circle(mapX(c.x), mapY(c.y), 5, COLOR.inkSoft).setDepth(5));

    if (fast) {
      gear.setAlpha(0.5);
    } else {
      // Indexing: tiles pop out of the document, then each passes through the embedder.
      tiles.forEach((t, i) => {
        t.setPosition(DOC.x + 10, DOC.y + 40).setAlpha(0);
        this.tweens.add({ targets: t, x: TILES.x, y: tileY(i), alpha: 1, delay: i * 80, duration: 500, ease: "Cubic.easeOut" });
      });
      dots.forEach((d) => d.setAlpha(0));
      this.tweens.add({ targets: gear, angle: 360 * 4, duration: 1600 + CHUNKS.length * 260, delay: 1300 });
      CHUNKS.forEach((c, i) => {
        const ghost = this.add.rectangle(TILES.x + 70, tileY(i) + 9, 60, 12, COLOR.inkSoft).setAlpha(0).setDepth(6);
        this.tweens.chain({
          targets: ghost,
          delay: 1300 + i * 260,
          tweens: [
            { alpha: 0.8, duration: 1 },
            { x: EMB.x + EMB.w / 2, y: EMB.y + EMB.h / 2, scaleX: 0.2, duration: 450, ease: "Quad.easeIn" },
            { alpha: 0, duration: 1 },
          ],
        });
        const d = dots[i];
        const out = this.add.circle(EMB.x + EMB.w / 2, EMB.y + EMB.h / 2, 5, COLOR.inkSoft).setAlpha(0).setDepth(6);
        this.tweens.chain({
          targets: out,
          delay: 1300 + i * 260 + 500,
          tweens: [
            { alpha: 1, duration: 1 },
            { x: d.x, y: d.y, duration: 500, ease: "Quad.easeOut" },
          ],
          onComplete: () => {
            out.destroy();
            d.setAlpha(1);
          },
        });
      });
      text(this, 30, H - 40, "Indexing runs once per text. Ask the question to run the rest of the machine.", { size: 13, color: CSS.muted, italic: true });
      return;
    }

    // Asking: the question takes the same embedder.
    const qCard = this.add.container(DOC.x, 470);
    const qText = text(this, 8, 6, QUESTION, { size: 12, color: CSS.question, bold: true, wrap: 250 });
    qCard.add([this.add.rectangle(0, 0, qText.width + 16, qText.height + 12, COLOR.surface).setOrigin(0).setStrokeStyle(1.5, COLOR.question), qText]);
    text(this, DOC.x, 446, "Your question", { size: 12, color: CSS.ink, bold: true });
    const qx = mapX(QUESTION_POINT.x);
    const qy = mapY(QUESTION_POINT.y);
    const qDot = this.add.circle(EMB.x + EMB.w / 2, EMB.y + EMB.h / 2, 7, COLOR.question).setAlpha(0).setDepth(8);
    const qGhost = this.add.rectangle(DOC.x + 100, 485, 90, 14, COLOR.question).setAlpha(0).setDepth(7);

    this.tweens.chain({
      targets: qGhost,
      delay: 300,
      tweens: [
        { alpha: 0.8, duration: 1 },
        { x: EMB.x + EMB.w / 2, y: EMB.y + EMB.h / 2, scaleX: 0.2, duration: 700, ease: "Quad.easeIn" },
        { alpha: 0, duration: 1 },
      ],
    });
    this.tweens.add({ targets: gear, angle: 360, delay: 900, duration: 600 });
    this.tweens.chain({
      targets: qDot,
      delay: 1500,
      tweens: [
        { alpha: 1, duration: 1 },
        { x: qx, y: qy, duration: 600, ease: "Quad.easeOut" },
      ],
      onComplete: () => this.retrieve(qx, qy, tiles, dots),
    });
  }

  retrieve(qx: number, qy: number, tiles: Phaser.GameObjects.Container[], dots: Phaser.GameObjects.Arc[]) {
    const ring = this.add.circle(qx, qy, 7).setStrokeStyle(2, COLOR.question).setDepth(4);
    this.tweens.add({ targets: ring, scale: 9, alpha: 0, duration: 900 });
    dots.forEach((d, i) => (TOP.includes(CHUNKS[i]) ? d.setFillStyle(COLOR.accent).setScale(1.5) : d.setAlpha(0.35)));
    TOP.forEach((c, rank) => {
      this.add.line(0, 0, qx, qy, dots[c.index].x, dots[c.index].y, COLOR.accent).setOrigin(0).setLineWidth(2).setDepth(3);
      // A copy of the tile rides from the map into the prompt.
      const src = tiles[c.index];
      (src.list[0] as Phaser.GameObjects.Rectangle).setStrokeStyle(1.5, COLOR.accent);
      const copy = this.add.container(dots[c.index].x - 70, dots[c.index].y - 9).setDepth(9).setAlpha(0);
      const block = this.add.rectangle(0, 0, 140, 46, COLOR.accentWash).setOrigin(0).setStrokeStyle(1, COLOR.accent);
      copy.add([block, text(this, 5, 3, `${rank + 1}. ${c.label}`, { size: 10, color: CSS.accentDeep, bold: true }), text(this, 5, 18, c.text.slice(0, 48) + "…", { size: 9, color: CSS.inkSoft, wrap: 130 })]);
      this.tweens.chain({
        targets: copy,
        delay: 400 + rank * 350,
        tweens: [
          { alpha: 1, duration: 150 },
          { x: PROMPT.x + 10, y: PROMPT.y + 12 + rank * 54, duration: 700, ease: "Cubic.easeInOut" },
        ],
      });
    });
    const qInPrompt = this.add.rectangle(PROMPT.x + 10, PROMPT.y + 12 + TOP_K * 54, 140, 26, COLOR.question).setOrigin(0).setAlpha(0);
    const qLine = text(this, PROMPT.x + 15, PROMPT.y + 17 + TOP_K * 54, "Question: When did…", { size: 10, color: "#FFFFFF", bold: true }).setAlpha(0);
    this.tweens.add({ targets: [qInPrompt, qLine], alpha: 1, delay: 400 + TOP_K * 350 + 600, duration: 300 });

    // The prompt pours into the generator, which types the answer.
    const flow = this.add.rectangle(PROMPT.x + PROMPT.w - 14, PROMPT.y + PROMPT.h + 20, 8, 0, COLOR.accent).setOrigin(0.5, 0).setAlpha(0.6);
    const genGear = this.add.star(GEN.x + GEN.w / 2, GEN.y + GEN.h / 2, 8, 12, 22, COLOR.muted);
    const toAnswer = this.add.graphics().setAlpha(0).lineStyle(2, COLOR.accent).lineBetween(GEN.x - 4, GEN.y + GEN.h / 2, 800, GEN.y + GEN.h / 2);
    toAnswer.fillStyle(COLOR.accent).fillTriangle(792, GEN.y + GEN.h / 2, 802, GEN.y + GEN.h / 2 - 5, 802, GEN.y + GEN.h / 2 + 5);
    const answer = text(this, 540, GEN.y + 4, "", { size: 14, color: CSS.ink, wrap: 240 });
    text(this, 540, GEN.y - 20, "6. Answer", { size: 12, color: CSS.ink, bold: true });
    this.tweens.add({
      targets: flow,
      height: GEN.y - PROMPT.y - PROMPT.h - 20,
      delay: 400 + TOP_K * 350 + 1100,
      duration: 500,
      onComplete: () => {
        this.tweens.add({ targets: genGear, angle: 360 * 3, duration: ANSWER_WITH.length * 35 });
        this.tweens.add({ targets: toAnswer, alpha: 1, duration: 300 });
        let n = 0;
        this.time.addEvent({ delay: 35, repeat: ANSWER_WITH.length - 1, callback: () => answer.setText(ANSWER_WITH.slice(0, ++n)) });
      },
    });
  }
}
