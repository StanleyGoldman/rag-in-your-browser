# Embedding the Lab

A build in `dist/` (`make build`) runs on any page that gives it an element to draw in, loads its script as a module and serves it under a CSP that allows WebAssembly. The blog's Lab page, `/blog/rag-in-your-browser/lab/` on stanprogram.com, is one such host. `index.html` in this repo is the smallest one, the page `make serve` shows.

## The files

Copy these from `dist/` into one folder on your site, keeping their layout:

```
lab.js       the Lab and Transformers.js, one ES module
lab.css      the Lab's styles
fonts/       IBM Plex, which lab.css loads, and its licence (LICENSE.txt)
ort/         ONNX Runtime's WebAssembly and its factory, which lab.js loads at run time
```

Leave out `index.html` and `shell.css`: they are this repo's own host page.

Every URL the Lab uses is relative to `lab.js`, so the folder can sit under any path. ONNX Runtime's files are found from `lab.js`'s own URL (`import.meta.url`), not from the page's, so the page itself can live elsewhere. The factory ships as `ort/*.js`, not `.mjs`, because nginx has no type for `.mjs`, and a module served with the wrong type fails to import. Serve `.wasm` as `application/wasm`.

## The page

```html
<link rel="stylesheet" href="path/to/lab/lab.css">
…
<noscript><p>The Lab runs in JavaScript, which is off in this browser.</p></noscript>
<div id="lab"></div>
<script src="your-usage-listener.js"></script>
<script type="module" src="path/to/lab/lab.js"></script>
```

The listener script is optional; see **Usage events** below.

- **The mount element.** `lab.js` looks for the element with id `lab` when it runs and draws the whole Lab into it: the six numbered stages on a sideways strip, the WebGPU help with a tab per browser, the note for phones and the model instructions. Anything already inside the element is replaced. The Lab adds the class `lab` to it. A page without `#lab` gets nothing.
- **`type="module"`.** `lab.js` is an ES module. As a classic script it fails to parse.
- **No JavaScript.** The Lab can't draw anything without JavaScript, so the `<noscript>` line is the host's to write.
- **Styles.** `lab.css` is complete on its own: the Lab needs none of the host's classes or custom properties. It styles only the mount element (`.lab`) and the Lab's own classes (`lab-*`), and draws the Lab on its own paper, in its own fonts, across the element's full width. It loads IBM Plex Sans and Mono from `fonts/` beside it, so a CSP with `font-src 'self'` is enough; `fonts/LICENSE.txt` is the fonts' SIL Open Font License, which must ship with them. The Lab is light only.
- **Re-theming.** Every colour comes from a `--lab-*` custom property. Set them on the mount element to re-theme the Lab, in a stylesheet of your own loaded after `lab.css`:

  ```css
  #lab { --lab-accent: #0f766e; --lab-accent-deep: #115e59; --lab-accent-wash: #ccfbf1; --lab-accent-border: #99f6e4; }
  ```

  The defaults sit in `:where(.lab)`, so any rule of yours on the element wins. Set on `:root` or `body` they don't reach the Lab, since the element sets its own. The properties, with what each one colours, are at the top of `src/lab.css`: `--lab-paper`, `--lab-surface`, `--lab-ink`, `--lab-ink-soft`, `--lab-muted`, `--lab-rule`, `--lab-accent`, `--lab-accent-deep`, `--lab-accent-border`, `--lab-accent-wash`, `--lab-link-hover`, `--lab-question`, `--lab-good`, `--lab-good-wash`, `--lab-bad` and `--lab-code-wash`, the file colours `--lab-file-1` to `--lab-file-8` (one per file on the map and in the file list; a ninth file takes the first again), plus the fonts, `--lab-font-sans` and `--lab-font-mono`, and the type scale, `--lab-size` (body text, buttons and headings, 16px), `--lab-size-small` (hints, statuses, lists and logs, 14px) and `--lab-size-title` (20px). The sizes are in px, so the host page's root font size doesn't change them. The map's contour lines have no property of their own: they run from `--lab-file-1` where chunks are few, through `--lab-file-3`, to `--lab-accent` where they crowd, so changing one of those three changes the contours too. (`--lab-dot` and `--lab-relief` in `lab.css` are the Lab's own, worked out from these for each dot and contour line; a host leaves them alone.)
- **Filling the window.** The Lab fills the element's width and is as tall as the window (`100dvh`), whatever its content: a header that never scrolls, with the title, a pill for each stage, the About card's "i" button and what the Lab is (in a fold that starts open, and stays closed on later visits once the reader closes it), over a strip of the six stages side by side. The strip scrolls sideways and each stage scrolls on its own (stages 5 and 6 together, so their answers stay level), so the page itself never scrolls, down or sideways, even at phone width. A page with its own bar above the Lab sets a smaller height on the element, in a stylesheet loaded after `lab.css`, so the two together fill the window: `#lab { height: calc(100dvh - 3rem); }` under a 3rem bar.

- **Usage events.** The Lab fires `rag-in-your-browser:usage` events on `window` and sends nothing anywhere itself. To count them, listen **before the Lab mounts**: the `gpu` event fires as soon as `lab.js` runs, so a listener added later misses it. Put your listener's script before `lab.js` on the page. Scripts run in page order, and a module script runs after every classic script above it. [`events.md`](events.md) lists each event and its fields. The blog loads its `track.js`, which forwards each event to Umami as `lab-<name>`, this way.

## What the Lab stores

The Lab keeps a little in the browser, under the page's origin. A host page shares these with it, and every other page on that origin that runs the Lab sees the same ones:

- **`localStorage`**: `rag-in-your-browser:model:embedder` and `rag-in-your-browser:model:generator`, the model chosen in each menu, and `rag-in-your-browser:intro-closed`, set to `1` while the reader keeps the "What this is" fold closed. Where `localStorage` is off, the menus start at their first model and the fold starts open.
- **The origin's private file system (OPFS)**: a `models/` folder at its root, with one folder per downloaded model. A model's Remove button deletes that model's folder.

The reader's text and questions are never stored: a reload starts empty. Storage belongs to the origin, so a reader who has the models on one site downloads them again on another, and clearing the site's data in the browser removes the models and the choices.

## The CSP

The Lab works under a strict policy. The blog serves it with this one:

```
default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://huggingface.co https://*.hf.co https://api.github.com https://gist.githubusercontent.com; style-src 'self'; font-src 'self'; img-src 'self'; media-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

What the Lab needs from it:

- **`script-src 'self' 'wasm-unsafe-eval'`.** ONNX Runtime compiles WebAssembly. `'self'` covers `lab.js` and ONNX Runtime's factory, which the Lab imports by URL from `ort/`. The Lab turns Transformers.js's WASM cache off, since that cache would turn the factory into a `blob:` URL, which `'self'` doesn't allow.
- **`connect-src 'self' https://huggingface.co https://*.hf.co`.** `'self'` covers ONNX Runtime's `.wasm`. The two Hugging Face hosts are for the model download, which runs only when the reader presses a model's download button. huggingface.co sends the large files on to its CDN, whose host varies (`us.aws.cdn.hf.co`, for one), hence the wildcard. A reader who picks model folders from disk instead fetches nothing from Hugging Face.
- **`connect-src https://api.github.com https://gist.githubusercontent.com`.** For **Add the gist** in stage 2: the Lab asks `api.github.com/gists/<id>` for the gist's files, and reads a file over 1 MB, which the API cuts short, from its raw link on `gist.githubusercontent.com`. Nothing goes to GitHub until the reader presses the button. A host that leaves these two out still runs the Lab; adding a gist then fails with a message saying the Lab couldn't reach GitHub.
- **`style-src 'self'`.** The Lab sets no inline styles: no `<style>` element and no `style="…"` attribute. `make check` checks the HTML and CSS of every build for both, and for root-relative or off-origin URLs (`tools/check-dist.mjs`).
- **`form-action 'none'`** is fine: the Lab has no `<form>`. Enter in the question box asks.

Nothing else is fetched. A gist is fetched without credentials, so GitHub allows 60 requests an hour from one IP address; the Lab says so when GitHub refuses. Transformers.js never reaches its CDN, since the Lab sets ONNX Runtime's file paths itself and turns remote models off.
