---
"@beff/aula": minor
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`@beff/aula` owns the module global of the open run and no longer exports it. Other packages get the engine from the capability bag: async code calls `await getEngineMemoized(capabilities)`, and sync code calls `getEngine(capabilities)`. `getEngine(capabilities)` fails before the entry awaits the load, with a hint to await `getEngineMemoized`. The public engine accessor export of `@beff/aula` is removed. The text functions of `aula-engine` take the capability bag first, and `nodeEngine()` gives a bag with the engine loaded.
