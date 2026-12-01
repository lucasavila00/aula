---
"@beff/aula": patch
---

The web player no longer draws a shape at a wrong size and place for one display frame when the shape changes how the Lottie file writes it. For example, a shape grows with `GrowFromCenter` (a transform of a small path) and then morphs into another shape (full paths at scale 1). Between two Lottie frames, lottie-web interpolated the path and the transform each alone, and their product was a picture that neither frame has. Now two keyframes of a layer interpolate only when they use the same encoding: the same path structure, and either the same path or no transform on both. Else the earlier keyframe holds until the next frame.
