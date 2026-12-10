---
"@beff/aula-cli": minor
---

The settings menu of the player has two new rows, to try other values while you watch (#1115): **Pauses** (the pause between paragraphs and between sentences) and **Music** (the level of the bed, the duck of each instrument and of the title card, and the times of the duck). Each row shows "Auto · <value>" for the video's value, has a number field for each value and a reset ("Use the video's value"), and is kept in `localStorage` (`aula.pauses`, `aula.mix`). A change makes the video again from the place that plays. The video module and `aula export` do not change.
