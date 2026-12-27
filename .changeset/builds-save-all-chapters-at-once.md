---
"@beff/aula-cli": patch
---

`aula build` and `aula build-cloud` save the chapters of all the videos and voices at the same time. Before, they saved one voice of one video after the other, so a project of short videos did not use all the cores. When a chapter cannot be drawn, the command shows the errors of the first such chapter in the order of the project.
