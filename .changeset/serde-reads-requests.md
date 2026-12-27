---
"@beff/aula-cli": patch
---

aula-cloud: serde reads the requests of the web app. A request with a wrong value still gets 400, with the text of serde, which names the first error and not each one.
