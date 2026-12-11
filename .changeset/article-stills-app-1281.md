---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The web app paints the article stills (#1281). The build worker draws each chapter on the estimated clock of its script, and the render worker paints its stills. Each still is kept in RAM, so it is painted one time. `aula site` writes no picture files for the stills now.
