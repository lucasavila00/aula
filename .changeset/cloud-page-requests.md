---
"@beff/aula-cloud": minor
---

The pages of aula-cloud load faster. A page sends its requests to the database, the file storage and git at the same time, and it sends each request one time. The Drafts tab reads the builds of all the drafts with one request.
