# Embedding the Lab

A build in `dist/` (`make build`) runs on any page that gives it an element to draw in, loads its script as a module and serves it under a CSP that allows WebAssembly. The blog's Lab page, `/blog/rag-in-your-browser/lab/` on stanprogram.com, is one such host. `index.html` in this repo is the smallest one, the page `make serve` shows.

## The files

Copy these from `dist/` into one folder on your site, keeping their layout:

```
lab.js       the Lab and Transformers.js, one ES module
lab.css      the Lab's styles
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
<script type="module" src="path/to/lab/lab.js"></script>
```

- **The mount element.** `lab.js` looks for the element with id `lab` when it runs and draws the whole Lab into it: the steps, the WebGPU help with the Linux flags, the note for phones and the model instructions. Anything already inside the element is replaced. The Lab adds the class `lab` to it. A page without `#lab` gets nothing.
- **`type="module"`.** `lab.js` is an ES module. As a classic script it fails to parse.
- **No JavaScript.** The Lab can't draw anything without JavaScript, so the `<noscript>` line is the host's to write.
- **Styles.** `lab.css` styles the Lab's own classes (`lab-*`). It reads the host's CSS custom properties for colours and fonts (`--rule`, `--accent`, `--font-mono` and the rest, as in `src/shell.css`) and the host's `.btn`, `.btn-primary`, `.mono`, `.post-title` and `.prose` classes. `src/shell.css` is a complete set to copy.

## The CSP

The Lab works under a strict policy. The blog serves it with this one:

```
default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://huggingface.co https://*.hf.co; style-src 'self'; font-src 'self'; img-src 'self'; media-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

What the Lab needs from it:

- **`script-src 'self' 'wasm-unsafe-eval'`.** ONNX Runtime compiles WebAssembly. `'self'` covers `lab.js` and ONNX Runtime's factory, which the Lab imports by URL from `ort/`. The Lab turns Transformers.js's WASM cache off, since that cache would turn the factory into a `blob:` URL, which `'self'` doesn't allow.
- **`connect-src 'self' https://huggingface.co https://*.hf.co`.** `'self'` covers ONNX Runtime's `.wasm`. The two Hugging Face hosts are for the model download, which runs only when the reader presses a model's download button. huggingface.co sends the large files on to its CDN, whose host varies (`us.aws.cdn.hf.co`, for one), hence the wildcard. A reader who picks model folders from disk instead fetches nothing from Hugging Face.
- **`style-src 'self'`.** The Lab sets no inline styles: no `<style>` element and no `style="…"` attribute. `make check` checks the HTML and CSS of every build for both, and for root-relative or off-origin URLs (`tools/check-dist.mjs`).
- **`form-action 'none'`** is fine: the Lab has no `<form>`. Enter in the question box asks.

Nothing else is fetched. Transformers.js never reaches its CDN, since the Lab sets ONNX Runtime's file paths itself and turns remote models off.
