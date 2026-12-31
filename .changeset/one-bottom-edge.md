---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`alignOnBorder` and `shiftOntoScreen` stop at the top of the band of the notice. **Before:** they moved an object to the bottom edge of the frame, and the notice of the video could cover it. **Now:** they use the same bottom edge as `toEdge` and `toCorner`.

`renderChapter` has no option `lint`. It always records the scene of the chapter.
