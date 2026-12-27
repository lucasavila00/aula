---
"@beff/aula-cli": patch
---

aula-cloud: the texts, the times, the file lists, the errors and the warnings of a build go to the bucket, each file by the hash of its bytes. Postgres keeps only their hashes, and the tables `sites` and `site_videos` go. A build with no change adds nothing to the bucket for its videos. The tab History gets the line of each version from the new column `summary` of `versions`. A new version of aula alone does not make each video "changed". The pictures of the lists are at the URL of their video, and `/stills/` goes. The MCP tool `list` gives the number of changed videos, with no number of chapters.
