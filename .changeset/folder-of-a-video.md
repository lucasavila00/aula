---
"@beff/aula-method": patch
---

The rules `project-layout` and `project-import` find the folder of a video by its id. Before, they used the folder of its thumbnail, so a thumbnail in `shared/` gave false warnings for the other modules of the video. Now it gives one warning.
