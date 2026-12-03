# IBM Plex web fonts

The Lab's type, the same IBM Plex that stanprogram.com uses. `src/lab.css` declares each face with `@font-face`, and the build copies the files into `dist/fonts/` with `LICENSE.txt` beside them, so they load from the build, same-origin. Licensed under the SIL Open Font License 1.1: see `LICENSE.txt`, which ships beside the fonts as the licence requires.

Copied unmodified from the blog's `assets/fonts/plex/`, which holds IBM's official releases, `fonts/split/woff2/` (the Latin1 subset):

| File | Face | Release |
| --- | --- | --- |
| `IBMPlexSans-Regular-Latin1.woff2` | Sans 400 | [`@ibm/plex-sans@1.1.0`](https://github.com/IBM/plex/releases/tag/%40ibm%2Fplex-sans%401.1.0) |
| `IBMPlexSans-Italic-Latin1.woff2` | Sans 400 italic | same |
| `IBMPlexSans-SemiBold-Latin1.woff2` | Sans 600, the Lab's bold | same |
| `IBMPlexMono-Regular-Latin1.woff2` | Mono 400 | [`@ibm/plex-mono@2.5.0`](https://github.com/IBM/plex/releases/tag/%40ibm%2Fplex-mono%402.5.0) |
| `IBMPlexMono-Medium-Latin1.woff2` | Mono 500, the Lab's bold mono | same |

Sans text set bold (600 or 700) gets the SemiBold face, and mono text set bold gets Medium, the heaviest mono face here; a browser may thicken Medium a little for a weight of 600 or more. The `unicode-range` in `lab.css` is the Latin1 subset's, from the release's `IBMPlexSans-Regular.css`.

To update: download the release's `ibm-plex-sans.zip` / `ibm-plex-mono.zip` (`gh release download '@ibm/plex-sans@<v>' -R IBM/plex`), copy the same files from `fonts/split/woff2/`, and update this table.
