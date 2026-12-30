---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`AulaDrawing` replaces `AulaThumbnail` and the plain function of `aula draw`. A thumbnail and the code of `aula draw` have one form, so a thumbnail file goes into `aula draw` with no change.

Change your files:

- In each module that `thumbnail` of `aula.json` names, write `AulaDrawing` in place of `AulaThumbnail`, in the import and in the call.
- In each file that you give to `aula draw`, for example `asset-examples.ts`, put the function in `AulaDrawing`:

```ts
import { AulaDrawing, m } from "@beff/aula";

export default AulaDrawing((theme) => m.Circle({ color: theme.picture.accent }));
```

The function of `aula draw` now gets the theme of the project. `drawing-invalid` is the one error of a wrong drawing: it replaces `thumbnail-invalid`, and `bad-module` for the default export of a thumbnail.
