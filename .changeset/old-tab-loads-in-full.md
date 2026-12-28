---
"@beff/aula-cli": patch
---

An open tab of aula-cloud compares its own version with each page that the server gives it: also an error page, the answer of an action and a reload in the background. After an update, the first of them loads the tab in full. Before, an error page gave the old tab the new version, and a later page could fail because its data was not of the type that the old code knows.
