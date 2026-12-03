// The Lab's entry point, bundled with Transformers.js from npm into
// dist/lab.js by build.mjs (esbuild, ESM). A host page loads it with
// <script type="module" src="lab.js"> and gives it an element with id "lab";
// the Lab draws itself there on the real browser (docs/embedding.md).

import { mount } from "./lab";
import { realRuntime } from "./runtime";

const root = document.getElementById("lab");
if (root) void mount(root, realRuntime());
