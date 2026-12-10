---
"@beff/aula-cli": patch
---

The `aula` command turns on Node's compile cache (`module.enableCompileCache()`), in the main thread and in the workers of the pool: a command starts about 0.1 s faster (#1166). The cache is in `NODE_COMPILE_CACHE`, or in `node-compile-cache` in the temp folder.
