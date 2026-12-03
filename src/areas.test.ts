import { expect, test } from "vitest";
import { areaAt, crowding, distinctiveWords, insideRing, namedAreas, wordIndex, wordsOf, type ContourLevel, type XY } from "./areas";

const square = (x0: number, y0: number, x1: number, y1: number): XY[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

// A map like d3-contour draws one: a wide ring around everything; two crowds in it, the garden
// (on the left, with a tighter ring at its heart) and the committee (on the right); one stray chunk.
const levels: ContourLevel[] = [[[square(0, 0, 100, 100)]], [[square(10, 10, 40, 40)], [square(60, 60, 90, 90)]], [[square(20, 20, 30, 30)]]];
const points: XY[] = [
  [15, 15],
  [25, 25],
  [22, 28],
  [35, 35],
  [65, 65],
  [70, 80],
  [85, 70],
  [95, 5],
];
const chunks = [
  { file: "garden.md", text: "The garden beds need water before the seeds go in." },
  { file: "garden.md", text: "Water the garden's seed beds each morning." },
  { file: "garden.md", text: "Seeds and water: the garden beds in spring." },
  { file: "garden.md", text: "Compost feeds the garden." },
  { file: "committee.md", text: "The committee meets to vote on the budget." },
  { file: "committee.md", text: "A committee vote needs five members." },
  { file: "committee.md", text: "Members of the committee vote each spring." },
  { file: "credits.md", text: "Adapted from the club's notes." },
];
const index = wordIndex(chunks);

test("insideRing: a point inside a ring, on its far side, and outside", () => {
  expect(insideRing([5, 5], square(0, 0, 10, 10))).toBe(true);
  expect(insideRing([15, 5], square(0, 0, 10, 10))).toBe(false);
});

test("wordsOf: lower case, 3 letters or more, no common words, possessives as their word", () => {
  expect([...wordsOf("The city's Garden and the series' end, at an Inn")]).toEqual(["city", "garden", "series", "end", "inn"]);
});

test("wordIndex: words in nearly every file name nothing, once there are 3 files or more", () => {
  const three = wordIndex([
    { file: "a.md", text: "Rockets, adapted from Wikipedia." },
    { file: "b.md", text: "Crew, adapted from Wikipedia." },
    { file: "c.md", text: "Launch, adapted from Wikipedia." },
  ]);
  expect([...three.everywhere].sort()).toEqual(["adapted", "wikipedia"]);
  const two = wordIndex([
    { file: "a.md", text: "Rockets, adapted." },
    { file: "b.md", text: "Crew, adapted." },
  ]);
  expect(two.everywhere.size).toBe(0);
});

test("distinctiveWords: the words a group's chunks share that the rest use less", () => {
  expect(distinctiveWords(index, [0, 1, 2, 3])).toEqual(["garden", "beds", "water"]);
  expect(distinctiveWords(index, [4, 5, 6])).toEqual(["committee", "vote", "members"]);
});

test("areaAt: the most crowded ring under a point, with its chunks; none off the map", () => {
  const heart = areaAt(levels, points, index, [25, 25])!;
  expect(heart.level).toBe(2);
  expect(heart.members).toEqual([1, 2]);
  expect(areaAt(levels, points, index, [50, 50])!.members).toHaveLength(points.length);
  expect(areaAt(levels, points, index, [200, 200])).toBeNull();
});

test("namedAreas: one name per crowd, from the widest ring that holds it alone, and none overlap", () => {
  const places = namedAreas(levels, points, index);
  expect(places.map((p) => p.words.slice(0, 2))).toEqual([
    ["garden", "beds"],
    ["committee", "vote"],
  ]);
  // The garden's heart nests in the garden's ring: the wider ring names it, and hovering anywhere in it shows the same words.
  expect(places[0].members).toEqual([0, 1, 2, 3]);
  expect(places[0].ring).toEqual(levels[1][0][0]);
  for (const p of places) expect(places.filter((o) => o !== p && insideRing(o.at, p.ring))).toEqual([]);
});

test("namedAreas: a ring around two crowds gets no name of its own", () => {
  // A middle level that wraps both crowds: a region of regions, not a place.
  const wrapped: ContourLevel[] = [levels[0], [[square(5, 5, 95, 95)]], levels[1], levels[2]];
  const places = namedAreas(wrapped, points.slice(0, 7), wordIndex(chunks.slice(0, 7)));
  expect(places.map((p) => p.words[0])).toEqual(["garden", "committee"]);
});

test("crowding: an area's contour level in words", () => {
  expect([0, 1, 2, 3, 4].map((k) => crowding(k, 5))).toEqual(["thin edge", "gentle rise", "busy slope", "busy slope", "peak"]);
});
