---
"@beff/aula-method": minor
---

One skill, `aula-video`, makes and changes a video (#1299). It replaces `aula-video-new`, `aula-video-edit` and `aula-video-polish`, which are removed. A video is a chain of assets (sources, script, storyboard, animation, and the look outside the chain): the skill makes the earliest asset that is missing or rejected, in the smallest part, and each asset after it, and keeps the others. So a request like "the script is great, redo the pictures" now has a skill. METHOD.md and REVIEW.md give one check for each finished asset (a text review of the script and the storyboard, and a picture review of each chapter) in place of the fixed roles, the numbered steps, the review rounds and the review of the whole video. The effort level now says whether to finish fast or to use the time, not a number of rounds. The Rewrites table has a row for the look.
