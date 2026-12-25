---
"@beff/aula-cli": patch
---

aula-cloud: **Retry** answers as soon as the new build starts. The page of the build, of its commit and of its version shows that the build runs, and then its end, with no reload. Before, the button waited until the build ended, and a proxy could stop the request with an error. The tool `retry` waits for the end, as before.
