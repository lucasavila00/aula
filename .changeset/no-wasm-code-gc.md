---
"@beff/aula-cli": patch
---

`aula` turns off V8's garbage collection of WebAssembly code. In Node 24 it could free a shared import wrapper twice while the worker threads of the pool start and end, and the process died with SIGTRAP (`Check failed: jit_page_->allocations_.erase(addr) == 1`).
