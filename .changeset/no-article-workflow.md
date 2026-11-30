---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

lonim no longer keeps the article narration and the editorial workflow of its first project:

- The narration takes the `say` texts directly. The CLI writes `script.json` (the title, then each chapter's heading and paragraphs) for `narrate.py`; no tool parses Markdown. `lonim script` still prints Markdown for people. `narrate` writes only `narration.wav` and `narration.meta.json`: `narration.mp3`, `narration.txt` and `script.md` are gone. The engine's `estimateNarration` and the new `narrationScript` take the title and the chapter texts.
- `s.paragraph()` takes no fields. Sources, mechanism and labels are kit data. `check` keeps only the engine's rules (metaphor, moves, move gaps, a stale narration). The codes `W-CHECK-NO-MECHANISM`, `W-CHECK-NO-SOURCES`, `W-CHECK-LONG-LABEL`, `W-CHECK-LABEL-ECHO`, `W-CHECK-SLIDE-PATTERN`, `W-CHECK-UNATTRIBUTED-DASHES`, `W-CHECK-NO-RECAP` and `W-LINT-LABEL` are removed. The example kit has these rules as `setCheck` checks (`kit.paragraph(s, { sources, mechanism, labels })`). A scene gives kit checks `s.text()` and `s.chapter`.
- `guard <project> <git-ref>` needs the reference: there is no `origin/main` default. It matches chapters by heading, so a moved scene module still compares, and a chapter that is not in the reference is a finding. `validate` does not run `guard`, and `status` has no "reviewed" column.
- `profile` is removed.
