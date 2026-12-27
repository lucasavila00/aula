---
"@beff/aula-cli": patch
---

aula-cloud: the bucket has the web app files of each release, so a rolling update works.

**Before:** each image of `aula-cloud-bff` gave only the web app files of its own release, at `/app/<path>`. During a deploy, a browser that asked a server for a file of the other release got a 404.

**Now:** when `aula-cloud-bff` starts, it puts its web app files in the bucket at `app/<path>`, and then it answers requests. Each server gives the files of all releases from the bucket.
