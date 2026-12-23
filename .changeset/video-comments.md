---
"@beff/aula-cli": minor
---

aula-cloud keeps comments on the videos, in two new tables. `comments` has the comments, each with the sentence that the narrator said. `fixes` has the comments that each draft fixes. Two new MCP tools use them: `comments` gives the open comments of a project, and `fixes` sets the list of a draft. The publish of a draft closes the comments of its list. The page of a video shows its open comments below the video. The page of a draft and the tool `list` give a warning when the draft removes a sentence that has an open comment. The draft can be published: the comment stays open, and the page of the project shows a warning on the video. The page Activity has a line for each comment that a person writes or closes.
