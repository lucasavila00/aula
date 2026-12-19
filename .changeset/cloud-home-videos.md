---
"@beff/aula-cloud": minor
---

The front page of the web app (`/`) shows a banner for each repository, with its published videos under it: the title of each video of `main`, linked to its published link, or "No videos yet". The page of a repository shows its published videos by series, with the description and the chapter count of each. A menu on each banner has **Branches** and **Delete**; **Sign out** ends the session at the issuer too, so its client needs the post logout redirect URI `<APP_URL>/`. An upload or a build whose `aula-bundle.json` has no title, description or chapter count, or whose site list has no series, is refused.
