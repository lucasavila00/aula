---
"@beff/aula-cli": minor
---

The page of a prebuilt video loads React, its router and the settings menu after the first picture, or at once when the viewer opens a menu. The controls under the video work before. The head of each page asks for the WebAssembly file that draws the scenes, so it loads while the script loads. A prebuilt video shows its first picture after 0.84 MB and not 1.09 MB (without its sound).
