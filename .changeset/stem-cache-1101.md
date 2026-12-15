---
"@beff/aula-cli": patch
---

The web player keeps the decoded music stems for the page (#1101): a video whose bed has a stem that another video of the page loaded does not download or decode it again. The stems stay in Cache Storage across visits, as before. A video still starts only when every stem of its bed is loaded.
