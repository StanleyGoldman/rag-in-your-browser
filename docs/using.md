# Using the Lab

A tour of the Lab's page, stage by stage: what each control does, what the Lab keeps in your browser, how to turn WebGPU on, and what its messages mean. The Post _RAG in your browser_ on [stanprogram.com](https://stanprogram.com/) explains the ideas. [`models.md`](models.md) covers the models. [`architecture.md`](architecture.md) says which code does each part.

## The page

The header never scrolls. It holds the title, a pill for each of the six stages, the "What this is" fold and a round "i" button, which opens a card of links: the build's version (to that build on GitHub), the repository, and its issues for reporting a bug.

Under the header, the six stages sit side by side on one strip that scrolls sideways. A click on a pill moves the strip to its stage. The pills turn green up to the stage you're on: the one you clicked or, as the strip scrolls, the one that shows most. Each stage scrolls up and down on its own. Stages 5 and 6 scroll together, so the two answers stay level.

The "What this is" fold starts open. Once you close it, it stays closed on later visits, until you open it again.

## Stage 1: Models

Stage 1 checks for WebGPU, then holds both models in one panel: the embedder (step 1a), which finds the chunks, and the generator (step 1b), which writes the answers. [`models.md`](models.md) says which models the menus list, how the download works and how to load a model folder from disk.

The map in stage 3 needs only the embedder. Ask in stage 4 needs both models.

Under the panel, a line says how much the site stores in this browser and how much it may use. The fold "Every file the models asked for" lists each file request and where it was answered from: a folder you picked or the browser's storage, a miss, or the network. The page's own fonts and the gists you load are not the models', so they aren't listed.

### The WebGPU check

The Lab needs WebGPU and a real GPU with the `shader-f16` feature. It asks the browser for its high-performance GPU and then its low-power one, and takes the first real GPU (not a CPU fallback) with `shader-f16`. Stage 1 lists what each request returned, one line each, so a computer whose high-performance GPU fits shows one line. If no GPU fits, the Lab stops with a message and opens its help on turning WebGPU on. [Browsers and WebGPU](#browsers-and-webgpu) below has the same steps and more.

### The GPU memory gauge

Once WebGPU is ready, stage 1 shows a gauge of the GPU memory the Lab is using: the total, a part for each model and one for the working space a run needs (the KV cache and scratch), and the peak so far, on a scale with room past what the chosen generator needs. WebGPU doesn't tell a page how much memory the GPU has or has free, so the gauge can't show that. It counts only the Lab's own buffers: both models run on the one device the Lab opens, and the Lab wraps that device's `createBuffer` to count each buffer until it's destroyed or collected. The models load in turn, so a buffer counts under the model that was loading when it was made, or under the working space when none was. ONNX Runtime pools and reuses freed buffers, so the split is a sketch; the total is exact.

## Stage 2: Your files

Stage 2 holds a list of named files, and the Lab chunks and searches all of them together. This text is the only place the answer in stage 5 may come from. There are five ways to fill the list:

- **Start from a sample:** pick one from the menu and press **Use the sample**. A sample replaces the files in the list.
- **New file:** makes an empty file and opens it in the editor, to write or paste into.
- **Add files:** adds `.txt`, `.md` and `.markdown` files from your disk.
- **Add a folder:** adds the `.txt`, `.md` and `.markdown` files of a whole folder. The folder keeps its paths (`notes/calendar.md`), and its hidden files and folders (`.git`) are skipped.
- **From a GitHub gist:** paste the gist's link or id and press **Add the gist**, or Enter. It adds the gist's `.txt`, `.md` and `.markdown` files beside the files already there. A secret gist works from its link.

Click a file to open it in the editor, where you can rename it or change its text; ✕ removes it, and **Remove all** empties the list. Blank lines separate paragraphs. A file you add under a name already in the list replaces it. A new or renamed file whose name is taken gets a number after it (`notes-2.md`). Typing in the editor with no file open starts a file, so pasting works. The list is in order of name, with each file's word count.

A gist's files go in a folder named for it (`gist-octocat-6cad326/notes.md`, or the sample's title for a sample). The Lab asks GitHub's API for the gist without signing in, which GitHub allows 60 times an hour per IP address. Only the gist's id goes to GitHub. A file over 1 MB, which the API cuts short, is read from its raw link.

Stage 4 says which file each chunk came from, and with more than one file the map in stage 3 colours each dot by its file, with a key. There are 8 file colours; a ninth file starts them again. The files live only in the tab: a reload starts empty.

### The samples

Each sample is a public GitHub gist of 6 or 7 Markdown files summarizing a Wikipedia article (CC BY-SA 4.0). Most are on a subject the default generator doesn't know, from 2025 and 2026, such as Artemis II or the 2026 FIFA World Cup; Cleopatra and Wordle are there as subjects it mostly knows. The **Start from a sample** menu starts on Grand Theft Auto VI, the first entry in `SAMPLE_GISTS`.

A sample's questions are listed under the files' hint, each in a numbered row with an **Ask** button. The button puts the question in stage 4, asks it and shows the map in stage 3, where the question's ◆ lands. Until both models are loaded, it only fills in the question and moves to stage 4.

The questions come from the gist's description. They follow ` Try: `, split by `|`: `Hurricane Melissa (2025). Try: Which island did it hit first? | How strong was it?`. A gist of your own with such a description gets the same numbered rows.

`SAMPLE_GISTS` in `src/logic.ts` lists the samples, each pinned to a gist revision, so editing a gist doesn't change the Lab until the pin moves. The summaries are in `content/wikipedia/` and the scripts that fetch, check and publish them in `tools/wikipedia/`; [`content/wikipedia/README.md`](../content/wikipedia/README.md) says how they are made.

## Stage 3: Chunks and the map

### How the text is chunked

**Cut at** says where the text is cut before the sliders apply. **Blank lines**, the default, starts a new chunk at every blank line, so a Markdown heading is a paragraph like any other: a short chunk of its own. **Markdown headings, then blank lines** also cuts at every heading (a line starting with `#` to `######`, then a space), and the heading lines are not chunks. Instead each chunk carries the headings it sits under, outermost first, as in `Wordle › Reception`. The embedder reads them on a line before the chunk's text, the prompt in stage 5 holds them the same way, and the chunk's panel in stage 4 shows them above its text. A chunk's word count is its own text's, headings not counted. A fenced code block (between ```` ``` ```` or `~~~` lines) stays one paragraph, and a `#` inside it is not a heading. Changing it embeds the text again and redraws the map at once.

Then two sliders set the chunks' length. **Chunk size** runs from 10 to 200 words in steps of 10, and starts at 120. **Overlap** runs from 0 to half the chunk size in steps of 5, and starts at 30. A paragraph of up to the chunk size is one chunk, kept as written. A longer one is cut into several chunks, and each repeats the last words of the one before it: that is the overlap. A chunk never crosses a blank line or goes from one file into the next. Lowering the size lowers the overlap with it when the overlap would pass half the size.

While you drag a slider, the line under it counts the new chunks. On release, the Lab embeds them and redraws the map. Text you type is embedded once you stop for a second. The sliders and Cut at wait while the model writes its answers. With all-MiniLM-L6-v2 and a size above about 190 words, the hint says the model reads only the start of a chunk: it stops at 256 tokens.

### The map

The map appears once the embedder is loaded and the text makes at least 3 chunks. Each dot is a chunk, and its number is its chunk's number in stage 4. The embedder turns each chunk into a list of numbers, and the map keeps only the two directions where the chunks differ most (PCA), so it is a rough sketch: the line above it says what share of the chunks' differences the map keeps. Distance on the map isn't the score, so the nearest dot isn't always the best match. With more than 40 chunks, only the retrieved ones are numbered; hover over a dot for the rest. The fold "How to read the map" under it has a short key.

The map is drawn with [D3](https://d3js.org/): contour lines show where chunks crowd, teal where they're few, through mustard, to orange where they're most. It zooms with its + and − buttons, the mouse wheel or a pinch, and a drag moves around it; **Reset view** goes back to the whole map, whose edges keep a margin around the outermost contour rings rather than stopping at the farthest dots. The dots and labels keep their size as you zoom, so close dots spread apart. The contour lines are worked out from the whole map's view, so zooming only makes the same rings larger; fitting them inside the frame scales the rings with the dots and never works them out again, so their size doesn't feed back into the fit.

The map has no axes, since the two directions PCA keeps mean nothing a reader can name. Instead the crowded areas carry place names in capitals: the two words their chunks share most that the rest of the text uses less. With 3 files or more, words found in 70% or more of the files are left out, such as a sample's subject or its licence line (`src/areas.ts`).

**Hovering an area** outlines it, washes it pale so its name reads over the contour lines, and fades the dots outside it, the dots' numbers and the dashed lines from the question. It names the area in place, with how many chunks it holds, how crowded it is (a thin edge, a gentle rise, a busy slope or a peak) and whether the question landed in it. The area is the innermost contour ring under the pointer, so it narrows as you move toward a summit; on a named place's own ring it has the words the name came from, and further in its words describe the smaller group. The area stays outlined and named while the pointer crosses its dots.

**Hovering a dot** shows a card beside it: its file, how it starts, which area it sits in, its 3 nearest dots and whether it was retrieved; its score and text stay in its panel. Hovering a dot also lights its panel in stage 4, and hovering a panel lights its dot. Hovering a file in the key under the map lights its dots, and hovering a dot lights its file in the key.

**Clicking a dot** (not dragging the map) pins it and its panel: the dot turns blue with a pulse and the other dots fade, the panel gets a blue outline and a "Picked on the map" badge, and stage 4's own list scrolls to the panel if it's out of sight, while the strip stays where it is. The pin holds while you hover elsewhere; a second click on the dot, a click on the empty map or Esc removes it.

After a question, the map shows it as a ◆ marked Q, with dashed lines to the chunks it retrieved.

## Stage 4: Ask and retrieve

Type a question and press **Ask**, or Enter. Ask waits until both models are loaded, there is text and there is a question; the hint under it says which one is missing. **Clear** empties the question and takes it off the map and the panels. The answers in stages 5 and 6 stay until the next Ask.

The Lab embeds the question and scores every chunk against it. The score is the cosine similarity of the chunk's embedding and the question's: 1 means the same meaning, 0 means unrelated. The chunks with the best scores are retrieved, and only they go into the prompt in stage 5. **Chunks retrieved**, the slider above the panels, sets how many: 1 to 8, starting at 3. More gives the generator more to read, and more that may not fit the question. Moving it after a question redraws the panels and the map's lines at once, from the same scores. It waits while the model writes its answers.

Stage 4 shows a panel for every chunk. Before a question, they are in file order. After one, the retrieved chunks are large, then every other chunk follows by score. Each panel has:

- its rank and its chunk number, with its score and a bar that is full for the best score;
- its file, its paragraph in that file and its length in words;
- cut at Markdown headings, the headings it sits under;
- how its place on the map compares with its score: `Score: 1st. Map: 13th nearest Q · the map puts it 12 places further`. Within one place, it says the map agrees;
- its text with the question's words marked. A word counts when it has 3 letters or more and isn't a common word such as "the" or "what", and it marks the words that start with it, so "wreck" marks "wrecked".

## Stages 5 and 6: the two answers

Each Ask writes two answers with the generator, one after the other: the GPU writes one answer at a time, and stage 5's comes first. Both run with thinking off, a 256-token limit and greedy decoding, which always takes the likeliest next token. While they are written, Ask, the sliders and the model controls in stage 1 wait.

**Stage 5, with retrieval.** The generator reads an instruction to answer only from the context and to say so when the answer isn't there, then the chunks retrieved in stage 4, then your question. The stage shows the answer as it is written and, under it, the prompt the model sees, word for word. A line gives the count of tokens, the time to the first token and the speed after it in tokens a second. The first answer on a page takes longest, while the GPU compiles its shaders.

**Stage 6, the model alone.** The same model gets only your question, as you would ask a chatbot: no chunks and no instruction. Its settings match stage 5's, so the prompt is the only difference. A line says what skipping retrieval saved: the time retrieval took, how many fewer prompt tokens it read and how much sooner, or later, its first token came.

Your text and the sliders don't change stage 6's answer, and greedy decoding gives the same answer to the same prompt. So when you ask the same question again, the Lab reuses stage 6's last answer and says so, and writes only stage 5's. Loading another generator ends that: the next Ask writes both.

**When the chunks change after an answer.** If you edit the files, move a slider or change Cut at after an answer was written, and the question is still there, the map and the panels are ranked again against it, from the new chunks. Stage 5's answer came from the old ones, so it dims, its status reads "Stale. Ask again." and a note says why. Stage 6's answer still stands, since it never saw the chunks. Moving **Chunks retrieved** off the count the answer was written with dims it the same way; moving it back, with the same chunks, makes it stand again.

## What the Lab keeps in your browser

The Lab keeps two kinds of thing, both in the browser's storage for the site it runs on:

- **Three small settings,** in local storage: the model each menu had chosen (`rag-in-your-browser:model:embedder` and `rag-in-your-browser:model:generator`), and that you closed the "What this is" fold (`rag-in-your-browser:intro-closed`).
- **The models you downloaded,** in the browser's private file storage for the site (OPFS), which your file manager never shows. Each model has a folder of its own, `models/<id>@<short commit>/`, such as `models/qwen3-0.6b@79346d3/`.

It keeps nothing else. Your files, your question and the answers live only in the tab: a reload starts empty.

**Each site keeps its own copy.** A browser keeps storage apart for each origin. The Lab at `http://localhost:8000/`, the one at `https://stanleygoldman.github.io/rag-in-your-browser/` and the one on the blog each download the models again, about 670 MB for the two defaults, and each remembers its own menu choices.

**To reset it.** A model's **Remove** button deletes that model's download and nothing else; a model already loaded stays in use until you load another or reload the page. To delete everything at once, the downloads and the three settings, clear the site's data in the browser's settings. Stage 1's storage line says how much the site holds.

A model's folder is named for its pinned commit. When a later build pins a model to another commit, it downloads that model again into a new folder, and Remove acts on the new one. Clearing the site's data removes the old one.

## Browsers and WebGPU

The Lab needs WebGPU and a real GPU with the `shader-f16` feature. [The WebGPU check](#the-webgpu-check) above says how it picks a GPU.

- **Chrome and Edge on Windows and macOS** have WebGPU on already.
- **Chrome on Linux:** keep **Use graphics acceleration when available** on in `chrome://settings/system`. Open `chrome://flags`, set **Vulkan** (`#enable-vulkan`) to Enabled, and press Relaunch. If the Lab still finds no GPU, set **Unsafe WebGPU Support** (`#enable-unsafe-webgpu`) to Enabled too. `chrome://gpu` lists, under Dawn Info, each GPU WebGPU can use and whether it has `shader-f16`.
- **Firefox on Linux:** open `about:config`, set `dom.webgpu.enabled` to `true`, then quit Firefox fully and start it again. Keep **Use hardware acceleration when available** on, under Performance in Settings.
- **Laptops with two GPUs:** the Lab uses the first one it is offered that has `shader-f16`, the high-performance one before the low-power one. Chrome 158 on Linux leaves it off for an Nvidia RTX 5090 Laptop GPU (its Vulkan driver has 16-bit maths, but Dawn doesn't expose the feature), so the Lab runs on the built-in Intel GPU.
- **Phones:** best effort. The download works there, but the generator needs a GPU with `shader-f16` and about 1 GB of free memory, which many phones lack. Picking a model folder doesn't work on phones.
- **Anything else:** [enablegpu.com](https://enablegpu.com/) tests WebGPU in the browser and has a guide for each browser, and one for Linux.

**The help on the page.** While the check runs and when it fails, stage 1 (Models) has a fold, "How to turn WebGPU on", with the Chrome and Firefox steps above and a link to enablegpu.com. Its tabs are **Chrome and Edge**, **Firefox** and **Something else**, which covers Safari and phones. When the check fails, the fold opens on the tab for the browser reading it (`helpTab` in `src/logic.ts`, from the user agent). Once WebGPU is ready, the Lab removes the fold, so a reader whose WebGPU works doesn't see it.

**To try the Lab with no GPU:** in Chrome, turn off **Use graphics acceleration when available** and relaunch: stage 1 lists `none` for both GPUs. With **Unsafe WebGPU Support** on as well, Chrome offers SwiftShader instead, a CPU stand-in without `shader-f16`, and the Lab refuses it. In Firefox, set `dom.webgpu.enabled` to `false` and restart.

## When something goes wrong

Each row is a message the Lab shows, shortened, with what it means and what to do.

### Stage 1

| Message | What it means | What to do |
| --- | --- | --- |
| "This browser has no WebGPU, so the Lab can't run here." | The browser has no WebGPU at all, or it is turned off. | Use a current Chrome or Edge on a desktop, or follow [Browsers and WebGPU](#browsers-and-webgpu). |
| "This browser has WebGPU, but it gave the Lab no GPU to use." | Both requests for a GPU came back empty: the GPU is turned off or blocklisted, which is usual on Linux. | Follow the steps for your browser in [Browsers and WebGPU](#browsers-and-webgpu). |
| "This browser has WebGPU, but no GPU it offers can run the generator." | The browser offered a GPU, but none is a real GPU with `shader-f16`. Stage 1 lists what each request returned. | In Chrome on Linux, turn Vulkan on. Many phones and older GPUs lack the feature. |
| "The GPU wouldn't open: …" | A GPU fits, but the browser didn't open it for the Lab. | Reload the page. If it stays, restart the browser. |
| "This device reports N GB of memory. The download may finish but the load fail" | The device reports little memory for the chosen generator. Only Chrome reports it. | Pick a smaller generator, or go on and see whether it loads. |
| "This browser can't store the download" | The browser has no writable private storage for sites. | Pick the model's folder from disk instead; see [`models.md`](models.md#loading-a-folder-you-already-have). |
| "The browser has no more room for this site's storage." | The site's storage is full. The finished parts of the download are kept. | Free some disk space or remove a model you don't use, then press Resume. Or pick the model's folder from disk. |
| "Download cancelled." or "The download stopped: …" | The download ended early. The finished parts are kept. | Press Resume to go on from where it stopped, or Remove to free the parts. |
| "The last load from this browser didn't finish" | A load began and never ended: the tab may have run out of memory and been closed. | Close other tabs and try again, pick a smaller model, or remove the model. |
| "Couldn't load … `std::bad_alloc`" | ONNX Runtime ran out of WebAssembly memory. The message says whether the weights are one file too big to load or the browser is short of memory. | Close other tabs and try again, or pick a smaller model. See [`models.md`](models.md#weights-as-external-data-and-the-1-gb-limit). |
| "The device (webgpu) does not support fp16" | An fp16 model from a folder, on a computer whose default GPU lacks `shader-f16`. | Pick an fp32 or q4f16 model. See [`models.md`](models.md#why-no-listed-model-is-fp16). |
| A folder's status says it is the wrong folder, or that files are missing | The folder picked isn't the model's folder, or isn't complete. The list under the picker shows each file the Lab looked for. | Pick the folder that holds `config.json`. See [`models.md`](models.md#loading-a-folder-you-already-have). |

### Stage 2

| Message | What it means | What to do |
| --- | --- | --- |
| "… isn't a .txt or .md file, so the Lab didn't read it." | The Lab reads only `.txt`, `.md` and `.markdown` files. | Save the text as one of those, or paste it into a new file. |
| "That isn't a gist link or id." | What you pasted is neither a gist's page nor its id. | Paste the gist's page, like `https://gist.github.com/octocat/6cad326836d38bd3a7ae`, or the id at its end. |
| "GitHub has no gist with that id." | The gist doesn't exist or was deleted. | Check the link. For a secret gist, paste its full link. |
| "GitHub lets a browser ask for 60 gists an hour without signing in" | Your IP address has used up GitHub's hourly allowance. | Try again within the hour, or add the files from your disk. |
| "GitHub answered N, so the Lab couldn't read the gist." | GitHub refused the request for another reason. | Try again later. |
| "The Lab couldn't reach GitHub for the gist" | The request never reached GitHub: the connection is down, or the page that hosts the Lab doesn't allow requests to GitHub. | Check the connection and try again. |

### Stages 3 to 6

| Message | What it means | What to do |
| --- | --- | --- |
| "A map needs at least 3 chunks" | The text makes fewer than 3 chunks. The scores in stage 4 still work. | Add text, or lower the chunk size. |
| "Couldn't embed the text: …" | The embedder failed on the chunks. | Move a slider or press Ask to try again. If it stays, load the embedder again. |
| "The text changed while it was being embedded. Ask again." | The files or sliders changed while Ask was waiting for the chunks' embeddings. | Press Ask again. |
| "Stale. Ask again." | The chunks changed after stage 5's answer was written. | Press Ask again for an answer from the new chunks. |
| "Failed: …" in stage 5 or 6 | Writing the answer failed. When stage 5's fails, stage 6's isn't asked. | Press Ask again. If it stays, load the generator again or pick a smaller one. |

To report a problem that isn't here, see **Reporting a problem** in the [README](../README.md#reporting-a-problem).
