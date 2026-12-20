---
"@beff/aula-cloud": minor
---

aula-cloud now retries a job by hand. On the job page and the commit page of the web app, **Retry** starts a new job with the same kind and input as a failed, stopped, refused or passed job. The MCP tool `retry(job)` does the same for an agent, with the job id `<project>@<commit>/<kind>/<n>`. There are no automatic retries. A retry is refused while the newest job of its input is waiting or running, writes only the R2 objects that R2 does not have, and counts as a start of its kind for the hourly limits of the signed-in person. The links of the commit change only when the new job passes.
