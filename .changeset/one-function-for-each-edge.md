---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine has each function one time, and the types of `@beff/aula` lose the records that no video can use.

**Before:** the engine had a second function for some work that another one does, for example for the left edge of an object. The types of `@beff/aula` also had the timeline of a whole video, which only the tests of aula made.

**Now:** these types are gone: `TimedVideo`, `VideoChapter`, `VideoCue`, `VideoClip`, `CaptionWord`, `SceneParts` and `SceneData`. `CaptionBlock` has no `from` and no `to`. All that a video calls stays: `getLeft`, `scale`, `rotate`, `Uncreate` and the others. The pictures, the sound and the files of a video do not change.
