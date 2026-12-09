---
"@beff/aula-cli": patch
---

Player: the loading indicator shows in the middle of the stage again: the stage's CSS put it above the picture, out of view, so a seek or a change of voice showed a black or frozen stage with no reason. After a change of voice, each chapter keeps the picture of the old voice, with no sound, until the new voice draws it: the player waits, and the indicator says "Drawing chapter <n>…".
