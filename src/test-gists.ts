import type { GistFile, SampleGist } from "./logic";

// Made-up texts for the tests, and two gists that hold them, served by the
// fake runtime (fake-runtime.ts) as GitHub's API would. The Lab's own samples
// are real gists (SAMPLE_GISTS in logic.ts); these stand in for them, so the
// tests need no network.
//
// The one-file text: a made-up lighthouse, one topic per paragraph.
// Paragraphs 1 to 4 are milestone 1's test text. The rest are near misses
// for its hard question, "When did the storm wreck the boat shed?": a gale
// that did other damage, the cove's boats, the keepers' later years. The
// answer stays in paragraph 4 alone ("the 1938 hurricane that washed away
// the boathouse"), sharing no word with the question but "the", so finding
// it takes meaning, not keywords. Every paragraph but the last is under
// CHUNK_DEFAULTS.size words, so by default each is one chunk. The last, the
// lens's restoration, is longer, so the defaults cut it into two chunks that
// overlap: something for the overlap slider to show.

export const SAMPLE = `The Harbor Point lighthouse was built in 1871 on a granite ledge at the mouth of Mill Cove. Its first keeper was Abigail Thorne, who kept the light for thirty-two years.

The tower is 54 feet tall and painted white with a single red band. Its original fourth-order Fresnel lens was replaced by an electric beacon in 1958.

Visitors can climb the tower on summer weekends from 10 a.m. to 4 p.m. Tickets cost $8 for adults and $4 for children under twelve.

The keeper's house next to the tower is now a small museum. It holds Thorne's logbooks, a model of the original lens, and photographs of the 1938 hurricane that washed away the boathouse.

In thick weather a fog bell rang from the gallery, struck by a clockwork hammer the keeper wound every four hours. In 1912 a diaphone horn replaced it, sounding two blasts every thirty seconds, and families across the cove wrote to the Lighthouse Board to complain.

The gale of November 1898 cracked three panes of the lantern glass. Thorne kept the lamp burning behind a canvas screen for eleven nights, until the supply ship could land with new glass.

Thorne retired in 1903, and her nephew Samuel Pike took over. He kept the light until 1939, when the Coast Guard took charge of the station and sent two men to replace him.

Mill Cove's lobster boats moor inside the ledge from April to November. Each winter they are hauled up on the beach below the tower, and the fishermen's co-op paints them there in March.

The light shows one white flash every six seconds. In clear weather it can be seen fourteen nautical miles out to sea, about as far as the Brimstone Shoal buoy.

The last resident keepers left when the beacon was automated in 1958. The house stood empty until the Harbor Point Historical Society leased it in 1974 and opened the museum the following summer.

Common terns nest on the outer end of the ledge. From May to July that part is roped off, and visitors are asked to keep to the path between the gate and the tower.

By the 1990s the tower's ironwork had rusted through in places, and the lantern leaked whenever the wind came from the east. The Historical Society spent six years raising money for repairs, with bake sales, a raffle of quilts sewn by members, and a grant from the state. In 1997 a crew from Portland lifted the lantern off with a crane and trucked it to a foundry, where the cast-iron panels were stripped, patched and repainted. While it was gone, the society tracked down the original Fresnel lens, which had spent forty years in a navy warehouse in Virginia, and paid to have its prisms cleaned and its brass frame rebuilt. The lantern came back in the spring of 2001 with the old lens inside it, though the electric beacon still does the real work. On the night of the relighting, more than four hundred people stood along the path and the rocks below the tower. The lens is lit now only once a year, on the anniversary of that night, and turns slowly for an hour while volunteers explain how its prisms bend the light toward the horizon.`;


// The several-file text: a made-up community garden's notes, one topic per
// file, in a folder as an upload of one would name them. The water shut-off
// date sits in calendar.md alone, and the rule for an untended plot in
// rules.md alone ("left untended for three weeks"), so a question about either
// shows which file retrieval found the answer in.

export const GARDEN: readonly { name: string; text: string }[] = [
  {
    name: "alder-street-garden/README.md",
    text: `The Alder Street Community Garden opened in 2009 on what had been the parking lot of a closed hardware store. The city leases the land to the garden for one dollar a year.

There are 48 raised-bed plots, a tool shed, two rain barrels and a shared herb bed by the gate. Volunteers run everything; there is no paid staff.

The garden's steering committee of five members meets on the first Tuesday of each month in the library on Alder Street. Any gardener may come and speak.`,
  },
  {
    name: "alder-street-garden/plots.md",
    text: `Each plot is a raised bed four feet wide and twelve feet long. Six plots by the gate are built waist-high for gardeners who use a wheelchair or can't kneel.

A plot costs $35 a season, or $15 for gardeners over sixty-five. The fee pays for water, mulch and repairs to the beds.

Plots are handed out in February. Last season's gardeners renew first; the rest go to the waiting list in the order people joined it. The list usually runs about two years long.`,
  },
  {
    name: "alder-street-garden/rules.md",
    text: `No synthetic pesticides or herbicides anywhere in the garden. Soap sprays, row covers and hand-picking are fine.

Keep the paths between beds clear and at least two feet wide, so a wheelbarrow can pass.

Dogs are welcome on a leash but must stay on the paths, and owners clean up after them.

A plot left untended for three weeks in the growing season gets a note on its stake. If nothing changes two weeks after that, the committee gives the plot to the next person on the waiting list.`,
  },
  {
    name: "alder-street-garden/notes/calendar.md",
    text: `The water comes on in mid-April, once the last frost has passed, and the committee shuts it off on November 1 so the pipes don't freeze.

Workdays are the second Saturday of each month from April to October, 9 a.m. to noon. Every gardener is asked to come to at least two.

The seed swap is in the library in early March. In September the garden holds a harvest potluck under the maple by the shed.`,
  },
  {
    name: "alder-street-garden/notes/compost.md",
    text: `The compost is a row of three wooden bins behind the shed. Fresh scraps go in the left bin; each month the pile moves one bin to the right, and the right-hand bin is ready to use.

Put in vegetable scraps, coffee grounds, leaves and spent plants. Keep out meat, dairy, weeds that have gone to seed, and anything diseased.

Whoever comes to the workday turns the piles. Finished compost is free to every gardener, a bucket at a time.`,
  },
];

/** Two gists in the shape of the Lab's samples: the lighthouse in one file, and the garden's five files, flat, as a gist holds them. */
export const TEST_GISTS: readonly SampleGist[] = [
  { id: "1111111aaaaaaaaaaaaa", revision: "a1a1a1a1", title: "Harbor Point lighthouse" },
  { id: "2222222bbbbbbbbbbbbb", revision: "b2b2b2b2", title: "Alder Street garden" },
];

const files = (docs: readonly { name: string; text: string }[]): Record<string, GistFile> =>
  Object.fromEntries(docs.map((d) => [d.name.split("/").pop()!, { filename: d.name.split("/").pop()!, content: d.text }]));

/** What GitHub's API answers for each test gist at its pinned revision, by URL. */
export const TEST_GIST_API: ReadonlyMap<string, object> = new Map([
  [
    `https://api.github.com/gists/${TEST_GISTS[0].id}/${TEST_GISTS[0].revision}`,
    {
      id: TEST_GISTS[0].id,
      owner: { login: "StanleyGoldman" },
      description: "Harbor Point lighthouse — A made-up lighthouse. Try: When did the storm wreck the boat shed? | Who was the first keeper of the Harbor Point lighthouse?",
      files: files([{ name: "harbor-point-lighthouse.md", text: SAMPLE }]),
    },
  ],
  [
    `https://api.github.com/gists/${TEST_GISTS[1].id}/${TEST_GISTS[1].revision}`,
    {
      id: TEST_GISTS[1].id,
      owner: { login: "StanleyGoldman" },
      description: "A made-up community garden's notes. Try: When is the water shut off at the Alder Street garden? | What happens to my Alder Street plot if I stop looking after it?",
      files: files(GARDEN),
    },
  ],
]);
