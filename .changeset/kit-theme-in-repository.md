---
"@beff/aula": minor
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The theme of a kit is in the `theme.ts` of the repository, one time for all the videos. A video imports no theme. It gives only what it changes: `theme: { rules: { "slow-move": "off" } }`.

```ts
// theme.ts
import { m } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "./shared/my-kit/index.ts";

export default m.mergeTheme(method, theme);
```

The notice of a theme (`theme.picture.notice`) is a string or `false`: the form `{ text: "Draft" }` is an error.
