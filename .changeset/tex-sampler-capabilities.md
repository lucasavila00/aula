---
"@beff/aula": minor
"@beff/aula-cli": patch
---

`videoRun` takes MathJax as a capability, `tex`, next to `getEngine`. `nodeEngine()` of `@beff/aula/node` gives both, so `await using run = await videoRun(await nodeEngine())` does not change. A bag of your own adds `tex: nodeEngine().tex`. MathJax still loads at the first formula.
