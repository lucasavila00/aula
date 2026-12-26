---
"@beff/aula-cli": patch
---

aula-cloud: the page of a draft reads `notPublishable` again after a person writes, closes or opens a comment on the draft. So **Publish** is disabled as soon as a comment is open, and enabled again as soon as the last one is closed. Before, it changed only when the page loaded again.
