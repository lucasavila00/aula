---
"@beff/aula-cli": patch
---

The Auto resolution of the player keeps all the pixels of the picture while the computer draws about 30 pictures a second. Before, it asked for up to 120 a second. When there are fewer than about 30, the picture gets 75% of its width and height, and then 50% only if 75% is not enough. Before, it went from 100% to 50% in one step.
