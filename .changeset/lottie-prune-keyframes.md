---
"@beff/aula-cli": patch
"@beff/aula": patch
"@beff/aula-method": patch
---

The Lottie file of a chapter is smaller. The engine leaves out each keyframe that the player draws within a small error (0.01 px for points) without it: a keyframe on the straight line between its neighbours. The first and the last keyframe of a move, the hold keyframes and the keyframes where the encoding changes stay. Calm motion costs about the same at any frame rate, and a fast curve keeps its detail.
