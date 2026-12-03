---
"@beff/aula": patch
---

A point of a point cloud (`m.Point`, `m.PMobject`, `m.PointCloudDot` and the others) is drawn as Manim CE's camera draws it: a block of whole pixels, with no antialiasing. The camera truncates the point to its pixel and fills from 1 pixel before it to 2 pixels after it, for a width of 4. Before, aula centred the square on the point, so it was one pixel up and left of Manim's.
