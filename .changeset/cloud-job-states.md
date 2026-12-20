---
"@beff/aula-cloud": minor
---

Each build job that is not ended has one owner, its Durable Object `Job`, and one deadline. A push whose event never comes ends `stopped` after 2 minutes, a build that waits for a free slot ends `stopped` after 60 minutes, and a build that runs for more than 60 minutes ends `stopped`: Retry builds it again. The states are `accepted`, `queued`, `running`, `passed`, `failed`, `refused` and `stopped`; `waiting` is gone. An ended job never changes. `list` says "not started", "in the queue", "the build stopped: retry the job …" and "not built". The D1 table `jobs` has `created_at` and `queued_at` in place of `started_at`: delete the install and deploy it again (ADR 27).
