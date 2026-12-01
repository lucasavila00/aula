---
"@beff/aula-cli": patch
---

`aula preview` takes the still of each move on the engine's frame grid: the last frame before the frame where the next move starts. Before, the still was 0.15 seconds before the next word, and at 5 fps it could show the first frame of the next move.
