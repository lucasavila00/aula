---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Breaking:** every command except `tokens` needs a `<folder>` argument. There is no cwd default. Old calls that omit the folder fail. Pass `.` for the current folder.

`preview`, `export`, `bundle`, `script` and `timeline` use the same root resolver as `check`, `web` and `site`. They accept `--include-drafts`. After filtering, they need exactly one project.

`<chapter>` is only a chapter id. The value `title` is not a chapter argument. The title card is the first scene of the video. It is not a chapter and it has no chapter id. A `check` or `preview` of the whole project includes the title card.
