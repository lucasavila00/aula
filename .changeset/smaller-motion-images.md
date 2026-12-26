---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula preview` puts the pictures of the movement of a chapter together in large images, up to 16 pictures in one image. Each picture in such an image is now 480 × 270 pixels, not 854 × 480. A full image is 1920 × 1080 pixels, not 3416 × 1920: Claude sees it at full size, and it costs an agent fewer tokens. The images of the stills and the files with one picture do not change.
