---
"@beff/aula-cli": patch
---

The player of `aula web` and `aula site` gives each chapter's scene to its render worker at once, on a port of its own, when the page gets it. Before, the scene went with the render worker's `add` task, which waits on the page while that worker is busy, so the scene could stay on the page and cross its thread later, for example while the viewer walked the slides.
