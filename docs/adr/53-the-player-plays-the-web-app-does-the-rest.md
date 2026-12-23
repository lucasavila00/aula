# ADR 53: the player only plays, and the web app does the rest

## Decision

In aula-cloud, the player is in a frame of the web app. The player plays the video. Each feature of aula-cloud is in the web app, around the frame.

| The feature needs                                         | Where it is | Examples                                                                  |
| --------------------------------------------------------- | ----------- | ------------------------------------------------------------------------- |
| Only the video                                            | The player  | Play, the seek bar, the captions, the speed, the chapters, the transcript |
| A person, a project, a draft, another video or the server | The web app | Comments, playlists, publish, the menu of a video, the activity           |

When a feature of aula-cloud needs something from the player, the two send messages:

- **The player sends an event.** It says what happened, with the data that only the player knows. It does not say what to do next.
- **The web app sends a command.** It is something that the player can already do, for example move to a place in the video.

A button is in the controls of the player only when a person needs it on the video, also in full screen. It does what the player must do, and sends its event. The host data of the page says if the button shows.

## Example: a comment on a video

1. A person presses the comment button in the controls.
2. The player pauses, leaves full screen, and sends an event with the time and the sentence at that time.
3. The web app opens the dialog. It has the text box, the errors and the call to the server.
4. The web app shows the list of comments under the frame. A click on a comment sends the command to move to its sentence.

The button is the same on a published video and on the video of a draft. The web app knows which one the page shows, and opens another dialog for a draft. The player does not know the difference.

The player has no text box, no dialog and no list for this. It does not know what a comment is: it only knows that a person pressed the button, and where.

The event has the sentence too, and not only the time, because the time of a sentence changes with the narrator and the pauses that the viewer picks. Only the player knows them.

## Why

- **The player ships with the videos.** Each video keeps the player of the aula version that built it. A change in the web app reaches each video at once. A change in the player reaches only the videos that are built again.
- **The player has other hosts.** A static site of `aula build` and the card in a chat have no projects, no drafts and no comments.
- **The frame has no session.** It is on another origin and cannot call the server as the person. The web app can.
- **One look.** The dialogs, the lists and the errors of aula-cloud are the components of the web app ([ADR 37](37-one-design-system.md)).

## Consequences

- A new feature of aula-cloud starts in the web app. It adds to the player only an event or a command, and a button if a person needs it on the video.
- The messages are in [the contract](../contracts/build-play.md#the-messages-of-a-player-in-a-frame). Each one is small: no text of a person, no list and no secret.
- The player shows an error of playback by itself. It tells the web app only when a file is missing ([ADR 43](43-a-new-version-loads-in-full.md)).
- The site of `aula build` on a static host has no web app around it, so the player also has the pages of its lists there. A page of aula-cloud does not show them.
