---
"@beff/aula-cli": patch
---

aula-cloud: git checks the token before it looks at the project. With no valid token, each address gets the same answer: call the tool `remote` for a new token. Before, a person with no token learned from the answer that an address had no project, or that its project was archived. Now only a person who can read an archived project gets "the repository … is archived".
