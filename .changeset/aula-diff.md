---
"@beff/aula-cli": minor
---

`aula diff <base.json> <head.json>` (or `aula diff <head.json>` with no base) compares two snapshots made by `aula check --snapshot` and prints one JSON object: each video's `state`, `head` and `whole`, each chapter's `state`, and the line diff of the timeline items of each changed chapter. It reads only the snapshots: no repository, no `aula.json` and no source file. Chapters whose items are equal have a `null` timeline.
