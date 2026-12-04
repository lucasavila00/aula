---
"@beff/aula-cli": minor
"@beff/aula": minor
"@beff/aula-method": minor
---

Chapters now render and export at 60 fps instead of 15 fps (30 fps export), removing stepped motion on 60 Hz displays while keeping `renderScene` at 15 fps for Manim parity. In the web app, the build and player now keep only the playing chapter and the next chapter in memory (dropping earlier chapters' Lottie animations and DOM containers while retaining their lengths and narration), keeping browser heap and memory low at 60 fps.
