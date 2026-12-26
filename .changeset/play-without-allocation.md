---
"@beff/aula-cli": patch
---

The painter of the player makes no new object for each picture while a video plays: it keeps its records and uses them again, and it draws a shape that changes on the canvas itself, with no `Path2D`. So the browser has less memory to clean while the video plays.
