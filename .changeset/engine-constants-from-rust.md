---
"@beff/aula-cli": patch
---

The engine build takes its constants from a native Rust binary of the engine crate, so a fresh `pnpm install` builds the engine. The engine component no longer exports `constants`.
