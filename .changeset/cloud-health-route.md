---
"@beff/aula-cli": patch
---

aula-cloud has the public route `GET /health` for probes. It answers 200 when the server can read its database, and 503 when it cannot.
