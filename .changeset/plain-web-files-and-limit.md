---
"@beff/aula-cli": patch
---

aula-cloud: `ServeDir` of `tower-http` gives the files of the web app, in place of our own code. It sends a file as a stream, and answers `If-Modified-Since` and a range. The files have a `Last-Modified` and no ETag. The hourly limits of the MCP tools count in the call of the tool: over a limit, the agent gets an error of the tool with the time to try again, not HTTP 429.
