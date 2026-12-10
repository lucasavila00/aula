---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A file is an import, as in Vite (#1127). A video or a kit imports each picture, clip and font file
(`import logo from "./brand/logo.svg"`) and gives the default export, an `Asset`, to `m.Image`,
`embed` (the file and `image`) and `theme.picture.fonts` (`{ family, file }`). `asset("…")` and
string paths are gone: a string is an error with the fix (`asset-path`), and a font entry has
`file`, not `path`. `@beff/aula` declares the modules of `mp4`, `webm`, `wav`, `mp3`, `png`,
`jpg`, `jpeg`, `webp`, `gif`, `svg`, `ttf` and `otf` for TypeScript. The new entry
`@beff/aula/vite` exports `aulaFiles()`, the Vite plugin for the Vitest of a kit
(`plugins: [aulaFiles()]` next to `setupFiles: ["@beff/aula/vitest"]`), so an imported file is
an `Asset` in kit tests too. Every loader of aula (the CLI in Node, the bundle of `aula web` and
`aula site`, and `aulaFiles()` in Vitest) loads an
import of a file with one rule, and stops at the line of an import whose file is not there
(`import-missing`) or that is neither a module nor a file that aula loads (`import-kind`), with
the fix. `aula site` carries exactly the imported files. The owner-root rule and `asset-outside`
are gone.
