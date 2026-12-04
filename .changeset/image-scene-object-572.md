---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

New object `m.Image("pictures/shot.png")`: a picture from a file of the project, an object of the scene that moves, scales, rotates and fades like a shape. PNG, JPEG and WebP are shown as they are, a GIF shows its first frame, and an SVG is a picture. The path is from the chapter file and inside the project folder. `check` reports at the line of the call a file that is missing, outside the project folder, in an unknown format, too large, or whose picture depends on the viewer (an animated WebP, a JPEG with an EXIF rotation, an SVG with text or a script). The picture is an image layer of the chapter's Lottie file, so `aula web`, the site, `preview` and `export` show it, and `aula bundle` and `aula site` carry its file.
