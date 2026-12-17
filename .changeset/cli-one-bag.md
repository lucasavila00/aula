---
"@beff/aula-cli": patch
---

The CLI makes its capabilities one time. The worker pool, the bundler and the source maps are made from them on first use and close when the command ends. In a series, `aula check` prints the lines of each video when its check ends, from the lines that the check returns.
