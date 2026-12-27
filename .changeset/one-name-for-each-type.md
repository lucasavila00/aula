---
"@beff/aula": minor
"@beff/aula-cli": patch
---

Each type of `@beff/aula` has one name. The names of `m` do not change.

**Before:** some types had a second name in the package, for example `RawMobject` for the engine's `Mobject`.

**Now:** a type has the same name in the engine and in the package:

- `RawMobject`, `RawAnimation`, `RawTracker` and `RawChapter` are `MobjectHandle`, `AnimationHandle`, `TrackerHandle` and `ChapterHandle`.
- `ScriptChapterText` and `ScriptParagraphText` are `SpokenChapter` and `SpokenParagraph`. `ScriptSayPart` is `SayPart`.
- `Video` and `Playlist` of the site list are `SiteListVideo` and `SiteListPlaylist`.
- `ArrangeInGridOptions`, `ShapeStyle` and `AngleShapeOptions` are `GridOptions`, `StyleOptions` and `AngleOptions`, their names in `m`.
- The settings that the engine takes for these three are `GridSettings`, `ShapeStyle` and `AngleSettings`.
