---
"@beff/aula-cli": minor
---

The text of a comment or an issue that a person did not send stays in the browser.

**Before:** a page of aula-cloud that loaded again deleted the text in the dialog. An open tab loads in full after each update of the server. A comment that the server refused on the page of a draft stopped the web app.

**Now:** `localStorage` keeps the text of each dialog of an issue, a comment and an answer. The dialog starts with it. The text goes away when the server takes it, when the person signs out, and after 30 days. The page of a draft shows why the server refused a comment.
