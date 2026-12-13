---
"@beff/aula": minor
"@beff/aula-cli": minor
---

A video is derived from its inputs in one place (#1461). `AulaVideo` and `AulaSeries` keep only what their author wrote: a video's `theme` is its own theme part. Its complete theme, its voice and its language are derived in one place, from it and the inputs of the run: the root's theme and language, the viewer's pick or `--voice`, and `--notice`. A change of any input resolves the video again, so nothing that depends on it stays stale. The non-commercial voice notice follows the voice that speaks (#1460): a pick of a Phonon 40M voice in the player shows it, and it comes first, before the video's own notice.
