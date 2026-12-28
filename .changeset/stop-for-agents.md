---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula-cloud: each build and each MP4 file is a job with a number, and an agent can stop a job with the new MCP tool `stop`.

**Before:** A build had the id `<org>/<address>@<commit>/<n>`, and an MP4 file had a UUID. Only a person could stop them, in the web app. `retry` took only a build, and answered when the new build ended. A file that failed or expired needed a new call of `export` with the same options.

**Now:** The tools `stop`, `retry`, `errors`, `warnings` and `export` take the number of a job, for example `{ "job": 1240 }`. `list`, `export` and `git push` give it. `stop` ends the programs of the job, and the next job of the queue starts. `retry` does the work of an ended job again, a build or an MP4 file, and answers at once with the new job.
