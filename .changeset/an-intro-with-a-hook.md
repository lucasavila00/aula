---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**The intro of a video can have a hook: a paragraph with a picture, 1 second after the title. `AulaIntro` makes it, and `intro` of a video in `aula.json` names its module.**

**Before:** a video was its title card, and then chapter 1. The commands called chapter 0 `title`.

**Now:** a video can name the module of its intro, beside its chapters:

```json
"intro": "bank-runs/intro.ts",
"chapters": ["bank-runs/a-bank-in-two-columns.ts"]
```

```ts
import { AulaIntro, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

export default AulaIntro({
  metaphor: "a bank with full shelves and a closed door.",
  ambientMotion: "breathe",
  timeline: () => [
    paragraph`a bank can close although it owns more than it owes.`({ sources: ["notes/bank-runs/report.md"] }),
    say`A bank can own more than it owes, and still close in one day.`,
    show`the shelves are full, and the door closes``50%`((s) => {
      /* … */
    }),
  ],
});
```

- `AulaIntro` is a chapter with no `id` and no `heading`: its card shows the `title` of `aula.json`. Each command runs it as chapter 0: `aula check 0`, `aula timeline 0:14`, `aula preview <out> 0`.
- The name of chapter 0 is `intro`, and no longer `title`: in the folders of `aula preview` and `aula speak`, and in the JSON. No other chapter can have the `id` `intro`.
- With no `intro`, the video starts as before. The rule `no-intro` of the method then gives a warning for a video with more than one chapter. To turn it off, give `rules: { "no-intro": "off" }` in your theme.
- `aula timeline` ends with `Length: 4 min 52 s (intro 15 s)`. In `--json`, `length` has `intro` in place of `titleCard`.
- The snapshot of `aula check --snapshot` and the article, the slides, the transcript and the Markdown page have the hook under the title.
- Scripts 9 of `RULES.md` says what a good hook is, and the text review of `REVIEW.md` checks it.
