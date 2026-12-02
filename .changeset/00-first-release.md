---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The first release of aula on npm. aula is the tool that a coding agent uses to make narrated explainer videos. There are three packages, and they always have the same version:

- `@beff/aula`: the engine. Chapters and kits import it.
- `@beff/aula-cli`: the `aula` command. It is one bundle, with the narration, the project bundler and the web app.
- `@beff/aula-method`: the method. `SKILL.md` has the production steps, `RULES.md` the rules, `REVIEW.md` the review rubric, and `paragraph` the checks of the rules that a program can check.

The packages need Node 24. They have no native dependency and no install script. Refer to [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md).
