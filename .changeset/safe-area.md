---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

One safe area for every chapter. The safe area is the frame less a margin on each side (0.27 units at the left and the right, 0.15 units at the top and the bottom), and clear of the docked heading by the same margin. The engine computes the margin from the camera modes: no mode, at any frame, moves a point of the safe area out of the frame or onto the docked heading.

`aula check` warns when a text or a shape of the content is out of the safe area, after any move, for every chapter and every camera mode (`layout-frame`). The camera checks `layout-camera-frame` and `layout-camera-chrome` are gone: the choice of a camera mode never changes the findings. To upgrade, move each object that gets a new `layout-frame` warning a little into the frame.

`aula preview` draws the edge of the safe area on each still and motion still as a thin blue dashed line. The method has a new rule (Pictures 11: keep the content in the safe area).
