---
"@beff/aula": minor
---

`m.MathTex` and `m.Tex` work in a kit's tests (#1592), and `@beff/aula` exports no load function. `loadEngine` is gone. A kit's Vitest lists the setup module `@beff/aula/vitest`, which loads the engine and MathJax: replace your setup file with `setupFiles: ["@beff/aula/vitest"]`. The package bundles the part of MathJax that it uses, in a chunk that only the setup module imports, and ships the MathJax license (Apache-2.0) in `dist/licenses/`.
