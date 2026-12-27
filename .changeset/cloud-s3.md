---
"@beff/aula-cli": patch
---

aula-cloud: the files that the viewers load go to an S3 bucket, each one by the hash of its bytes, in place of a tar for each site in the volume `builds`. The new tables `sites` and `site_videos` say which files a video has. The new setting `s3` has the endpoint, the region and the bucket, and the environment variables `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` have the access key. Make a backup of the bucket.
