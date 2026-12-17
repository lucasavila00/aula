---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine keeps no narration language between calls: each text rule, chapter pass, cue and caption takes the language of its video. The CLI makes its source maps and its module hooks once, in its entry, and passes them to the commands.
