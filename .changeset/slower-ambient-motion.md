---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The ambient motion `"push-in"` is removed, and the two that move the picture of a chapter are slower. A viewer no longer sees the movement.

- `"breathe"` makes the picture 2 % larger and back in 48 seconds (it was 32).
- `"drift"` moves the picture 0.11 units to each side in 128 seconds (it was 64).
- `"off"` does not change.
- The safe area is a little larger: x from −6.97 to 6.97, y from −3.92 to 3.92, and y −3.52 above the notice band.

To upgrade a video, write `ambientMotion: "breathe"` in each chapter that has `ambientMotion: "push-in"`. If the picture is wide, or reads from left to right, write `ambientMotion: "drift"`.
