---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A paragraph can have its own pause: `paragraphPauseSeconds`, beside `sources`. It has the same name, limits and error as the setting of the theme, and that paragraph uses it in place of the value of the theme.

```ts
paragraph`the bank owes more than it holds.`({ sources: [REPORT], paragraphPauseSeconds: 5 })
```
