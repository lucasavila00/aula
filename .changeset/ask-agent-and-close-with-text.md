---
"@beff/aula-cli": minor
---

The page of a draft in aula-cloud has the button **Ask agent** in place of the buttons that changed the list of its comments, and a person closes a comment only with a text. **Ask agent** gives a prompt to copy. The agent looks if the draft does what the comment asks, corrects the draft, and adds the comment to the list with the tool `fixes`. Only this tool changes the list. **Close** below a video opens a dialog that asks why. aula-cloud keeps the text in the new column `closed_text` of `comments`, and the page Activity shows it. A comment then always gets an answer: the draft that fixes it, or the text of the person who closed it.
