---
"@beff/aula-cli": patch
---

aula-cloud: when the S3 bucket loses the site file of a build that passed, the git + build server builds the commit again by itself. It looks each minute for the file of the newest commit of each open draft and of `main`. Before, the video did not play until a person clicked **Retry**. The new build does not count for the hourly limit of a person. An error of S3 starts no build.
