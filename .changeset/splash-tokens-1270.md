---
"@beff/aula-cli": patch
---

Player: the splash keeps one copy of the page colours, and one meaning of MB (#1270):

- The page tokens (`--aula-page-*`), the default accent and error are `PAGE_TOKENS` of `@beff/aula-core/page-tokens`, put inline in the head before the splash's style (and in a static view's page); `app.css` does not declare them again. The splash uses the tokens in each mode (its grey text is `--aula-page-fg-2`, and a waiting row is the same, so its text has 4.5:1 contrast in light and in dark mode).
- `megabytes` is the one function of `@beff/aula-core/run` (1024² bytes, one decimal), used by the splash's voice row and by the picture and clip size messages: a file of one size shows the same MB in the splash and in the CLI. The splash no longer divides by 10⁶ or rounds above 10 MB.
