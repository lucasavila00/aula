---
"@beff/aula-cloud": patch
---

A build ends when a Container command or its git fetch stalls instead of staying "building" forever. The build retries a stalled git checkout or npm ci once, records a failed build when a Container error is thrown, and bounds the git and npm requests that the Worker makes for a Container.
