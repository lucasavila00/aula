---
"@beff/aula-cli": minor
---

aula-cloud says first which videos a draft adds, removes and changes.

**Before:** the tab **Changes** had one list, and some of its texts were false. A draft that replaced a video said "Every video changed".

**Now:** the tab starts with a line such as "1 video added, 1 removed, 7 unchanged." Then it has a group for each kind, and each changed video says what is not the same. `aula build-cloud` writes `settings` for each video: a hash of its title card, of its music and of its captions. The number and the heading of the default chapter card are not in the picture hash of a chapter any more.
