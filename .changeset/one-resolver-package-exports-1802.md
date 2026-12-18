---
"@beff/aula-cli": patch
---

The bundler and the `theme` fallback of `aula.json` now share one resolver of package exports (#1802). A `theme` specifier that Node's `require.resolve` refuses (an `exports` with only an `import` condition) resolves through the bundler's `resolveBare`, and its errors name paths from the filesystem root like the bundler's.
