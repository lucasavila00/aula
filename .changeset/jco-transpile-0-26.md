---
"aula-engine": patch
"@beff/aula-cli": patch
---

The engine glue comes from `@bytecodealliance/jco-transpile` 0.26, which tests for JSPI once instead of in each export. The load no longer needs a `WebAssembly.promising` shim, and it is fast in browsers and Node versions without JSPI.
