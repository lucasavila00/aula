---
"@beff/aula-cloud": patch
---

A git request with two `Authorization` headers (a clone that keeps a token, and a `git -c` with another) gets a clear git error: keep one token per clone, and set a new token with `git config`. Before, git showed only `The requested URL returned error: 400`. `list` shows a new draft as soon as the app accepts its push (`building: waiting, <seconds> s`), and no longer waits for the push event. `remote` and the instructions of the MCP server say: one token per clone.
