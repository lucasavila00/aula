---
"@beff/aula-cli": patch
---

`aula check` on a playlist keeps the state of each check worker in one place: one state (warming, idle, running, retiring, dead) and one function that changes it (#807). A worker that cannot start (for example, no network on the first run, so the weights do not download) now stops the check with one clear error: "the check worker did not start", with its exit code and its last lines of stderr. Before, the pool started new workers with no limit, and the check did not end. When the check stops during a job, the pool stops every worker and starts no new one.
