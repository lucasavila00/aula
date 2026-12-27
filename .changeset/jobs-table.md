---
"@beff/aula-cli": patch
---

aula-cloud: the queue of the build server is a queue of jobs, and a build is its only kind. The new table `jobs` has who asked for a job, its place, its state, its step, its times and its log. The table `builds` keeps only the commit, the site, the result and the number of warnings. The table `build_log` is now `job_log`. The pages and the MCP tools show the same.
