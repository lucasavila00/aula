---
"@beff/aula-cloud": minor
---

The R2 of aula-cloud is immutable (ADR 33). Each write to R2 has the condition `If-None-Match: *`: a key that R2 has is not written again, and nothing deletes an R2 object. The site of a job has an id from the job id (the SHA-256 of it in base32), not a random id: a store of a site that R2 has writes no new site, and a tar with no index (a store that stopped) fails the job.
