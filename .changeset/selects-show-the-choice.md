---
"@beff/aula-cli": minor
---

aula-cloud: a select that saves at once shows the choice while it saves, and Retry removes its old error.

**Before:** The select of the role of a person showed the old role until the answer came, and it took a second choice. Nothing showed when the server refused the new role of an invited person. The error of Retry stayed during the next try.

**Now:** The role, the visibility of a project and the role of everyone who signs in stay on the choice until the answer comes, and they take no second choice. When the server refuses the new role of an invited person, the row shows the saved role and the error. The error of Retry goes away when the next try starts. A screen reader reads what the visibility of a project means at its select.
