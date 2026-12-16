---
"@beff/aula-cli": minor
"@beff/aula": minor
"@beff/aula-method": minor
---

aula now requires Node 26. In Node 24 (V8 13.6), a worker thread of the pool that tiers up a WebAssembly import wrapper could free a wrapper that the code GC had already freed, and the process died with SIGTRAP (`Check failed: jit_page_->allocations_.erase(addr) == 1`). The V8 14.6 of Node 26 has a new wrapper cache without this defect. When `node --version` is older, put Node 26 first on `PATH`: `export PATH="$(dirname "$(npx -y node@26 -p process.execPath)"):$PATH"`.
