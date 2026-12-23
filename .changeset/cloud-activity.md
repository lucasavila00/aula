---
"@beff/aula-cli": minor
---

The database of aula-cloud has a new table, `activity`, and the web app has a new page, **Activity**. The server writes one row for each action in a project: a new project, a rename, an archive, a push, a publish, a close and a retry. The page lists the actions of all the projects, newest first, so that each person can see who did what and when. The home page always has the tabs **Projects** and **Activity**. A row keeps the names of its time: after a rename, the older rows show the old name.
