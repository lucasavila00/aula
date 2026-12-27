---
"@beff/aula-cli": patch
---

- aula-cloud refuses the tool `archive` for an issue that a person closed. An agent could archive its own issue after a person closed it with an answer, and the answer then went out of the list of the closed issues.
- When the background process of `aula` ends two times at its start, the error says to add `--isolation process` to the command. It said to run the command again, which gave the same error.
