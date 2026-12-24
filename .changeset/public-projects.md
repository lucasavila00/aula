---
"@beff/aula-cli": minor
---

aula-cloud: each project has the setting **Visibility**, in **⋯ → Settings**: **Private**, **Public, unlisted** or **Public, listed**. A published video of a public project has the link `/v/<key>`: anyone with the link can watch this one video, with no sign-in. For an unlisted project, nothing lists the videos. For a listed project, anyone can open the page of the project and of each playlist, with the published videos, and a search engine can find them. The page of a published video has the button **Share**, with the link of the video, and in a public project with the code of an `<iframe>`: the player of the video at `<media>/embed/<key>`, for a page of another site. A listed project and its playlists have it too. The host data of a site (`aula-host.json`) has the new field `comment`: the player shows the comment button only when it is true.
