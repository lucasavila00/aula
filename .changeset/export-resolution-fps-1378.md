---
"@beff/aula-cli": minor
---

`aula export` chooses its resolution and frame rate (#1378): `--resolution <720|1080|1440|2160>` gives the height in pixels (the width is the height × 16 / 9), and `--fps <30|60>` gives the frame rate. By default it is 1280 × 720 at 60 fps, as before.
