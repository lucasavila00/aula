---
"@beff/aula-cloud": minor
---

aula-cloud stores its pipelines with generic types: each step is one entry of `StepTypes` and one name in a plan of `PLANS`. The step rows, the step files (`pipelines/<pipeline id>/steps/<step>.json`), the pipeline file and the states follow from them. An install resets its pipeline data.
