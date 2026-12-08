---
"@beff/aula": patch
---

The engine still loads in about 0.03 s where there is no JSPI (Node 24, Firefox, Safari). The engine's bindings now test for JSPI one time, so the load no longer changes `WebAssembly.promising` while it runs.
