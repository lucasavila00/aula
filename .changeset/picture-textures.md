---
"@beff/aula": minor
---

Pictures are textures (#896). The player and the export draw every picture (PNG, JPEG, WebP, GIF and SVG) through one texture mechanism, in Rust, which both use:

- Before playback, aula finds the largest size of each picture on screen in the chapter, from the recorded scene. It makes one texture at that size, and a mip chain from it (1/2, 1/4 and smaller), in linear light with premultiplied alpha.
- Each frame draws the picture from the two levels nearest to its size on screen and blends them (trilinear filtering). A move, a turn, a fade, a zoom or a scale makes no new pixels.
- A picture is never shown larger than its texture. Only a raster file shown larger than its own pixels is stretched.
- A texture side is at most 8192 pixels. `aula check` says when a picture needs more (`picture-too-large`).

So a zoomed SVG is sharp in the player, a large photo shown small uses less memory, and the player and the export give the same picture.
