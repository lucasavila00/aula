---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

A part of a video is a chapter everywhere: nothing in the API says "scene". A chapter module is `export default defineChapter({ heading, metaphor, body: (c) => { … } })`: one fields object, as `defineProject` takes. There are no aliases for the old names.

- `defineScene` → `defineChapter`, `isSceneDefinition` → `isChapterDefinition`, `runScene` → `runChapter`, `SceneDefinition` → `ChapterDefinition`, `SceneRun` → `ChapterRun` (its `sceneSeconds` → `chapterSeconds`).
- The object of the body is the type `Chapter`, a top-level export (`m.Scene` is removed). Its `chapter` getter (number and count) is `position`. The old header type `Chapter` is `ChapterFields`, which also has `body`.
- `runTitle(metaJson, theme, name, fps, lint)` → `runTitle({ metaJson, theme, name, fps, lint })` (`TitlePass`), as `runChapter` takes a pass object.
- The codes `E-SCENE-*` → `E-CHAPTER-*`. The new code `E-CHAPTER-DEFINE` is a wrong field of `defineChapter`. Messages and docs say "chapter module", "chapter line" and `c.say`. `docs/scenes.md` is `docs/chapters.md`.
- The WIT resource `scene` is `chapter`, and its row `chapter` is `header`. The Rust `lonim_engine::Scene` is `Chapter`, and the old `Chapter` header is `Header`.

To change your chapter modules, kits and tests, run the codemod from a lonim checkout, then your formatter:

```bash
node scripts/codemods/define-chapter.ts <folder> ...
```

It changes the imported names, `m.Scene`, the call to one object, the body parameter `s` to `c` (when `c` is free) with its `.chapter` to `.position`, and the `E-SCENE-` codes in strings.
