---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The engine has five hard limits. A scene over one of them gets a clear error at the call, with the fix, and not a wasm trap: groups nested more than 500 levels deep, animations nested more than 100 levels deep, an object with more than 100 000 curves, a move that shows more than 20 000 shapes at one time, and a chapter whose recording is more than 1 GiB. Refer to the limits in `docs/agents/api.md`.
