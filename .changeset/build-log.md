---
"@beff/aula-cli": patch
---

aula-cloud writes each line of a build into a file at the moment that it comes, and the page of the build shows it in code mode, also while the build runs. The steps are a list as in GitHub Actions: each has its state and its time, and opens to its numbered lines. The step that runs is open, and the window follows its new lines until the person scrolls up. The step that failed is open at its error. **Raw log** opens the log as plain text. A log has 1 MB or less. The page of a build does not show **aula check** as a step of its own: its lines are in **aula build**. The step `wait` is `queue`.

When a server runs `aula build`, `aula narrate` or `aula mix` (`AULA_SERVER`), the command writes its progress on stdout. `aula check` in a terminal also shows its progress for a repository with one video, and says which videos it checked.
