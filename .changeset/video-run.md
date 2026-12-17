---
"@beff/aula": minor
"@beff/aula-cli": patch
---

A test opens its aula run itself: `await using run = await videoRun(await nodeEngine())`, with `videoRun` from `@beff/aula` and `nodeEngine` from `@beff/aula/node`. `videoRun` takes a DIY capability bag (`Capabilities<EngineCapability>`): `@beff/aula` now depends on `@beff/diy` and exports the types `EngineCapability` and `EngineClient` (what `getEngine` gives). The setup module `@beff/aula/vitest` is removed: delete its `setupFiles` line from your Vitest config. An `m.*` call outside a run is an error that names `videoRun`. The accent-contrast check of a theme runs when the video is resolved, not when `AulaVideo` is called.
