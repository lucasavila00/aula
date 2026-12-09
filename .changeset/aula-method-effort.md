---
"@beff/aula-method": minor
---

The aula skill has an effort level: `draft`, `normal` or `full`. It sets the number of review rounds of a video. Each round starts a new reviewer, so fewer rounds make a video faster and cheaper.

- `draft`: one text review and one picture review on each chapter. The fixes get no second review. There is no review of the whole video and no polish.
- `normal`: two rounds at most of each review, the review of the whole video, and the polish findings of the first round. This is the default.
- `full`: the loop limits of earlier versions, and each polish finding.

Ask for the level in words, for example "a quick draft" or "full quality". With no such words, the level is `normal`. The findings of `aula check` and `aula preview` are fixed at each level. When the review rounds end with open findings, the coordinator gives them to you with the video.
