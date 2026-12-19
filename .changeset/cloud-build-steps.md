---
"@beff/aula-cloud": patch
---

`list` shows the step of a build that runs and the seconds since the push (`building: npm ci, 20 s`), and the time of each step when the build ends (`npm ci 31 s · aula check 6 s · … (total 52 s)`). The instructions of the MCP server say that a build takes about a minute. The Worker logs a JSON line for each step of a build.
