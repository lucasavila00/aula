---
"@beff/aula": patch
---

The types of `@beff/aula` now export each name that its JavaScript exports. In 0.18.0, `dist/index.d.ts` did not declare `defineSeries` and `voices`, and did not export `ProjectFont`, `SeriesFields`, `SeriesDefinition`, `Voice`, `Music`, `CameraMode`, `ParagraphOptions` and `ProjectFieldsOf`. `aula check` passed, but `tsc --noEmit` failed on a project that used these names. Remove the workarounds: import these names from `@beff/aula`.
