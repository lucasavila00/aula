---
"@beff/aula": minor
"@beff/aula-cli": patch
---

The G2P data and the taggers are capabilities: `getG2p` gives the engine with the G2P data, and `getTagger(language)` the engine with the tagger of the language. `nodeEngine()` of `@beff/aula/node` gives both, so `await using run = await videoRun(await nodeEngine())` does not change. A bag of your own that reads text takes them from `nodeEngine()`. A file loads at its first use, as before.
