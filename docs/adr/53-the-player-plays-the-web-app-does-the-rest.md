# ADR 53: The player only plays, and the web app does the rest

In aula-cloud, the player is in a frame of the web app.

| The feature needs | It is in | Examples |
| --- | --- | --- |
| Only the video | The player | The captions, the narrator, the transcript, the slides |
| A person, a project, another video or the server | The web app | The issues, the comments, the pages of the playlists, the publish |

When a feature of the web app needs the player, the two send [messages](../contracts/build-play.md#the-messages-of-a-player-in-a-frame):

- **The player sends an event.**
- **The web app sends a command** for something that the player can already do, for example to move to a paragraph.

A button is in the player only when a person needs it on the video, also in full screen, such as the button **New issue**. It sends an event, and the web app has the rest.

The playlist of the video and the next video at the end are in the player for the same reason. The web app says which videos these are. A click, or the countdown of the autoplay at the end, plays one in the open player, because a browser plays sound only in a document that a person clicked. The player then sends an event, and the web app [opens the page of that video around the same frame](../contracts/build-play.md#another-video-in-the-open-player).

## Why

- **The player ships with the videos.** A change of the web app reaches each video at once. A change of the player reaches a video only when its project updates aula and builds again.
- **The player has other hosts.** A static site has no projects, no drafts and no issues.
