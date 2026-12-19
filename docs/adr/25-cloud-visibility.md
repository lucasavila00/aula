# ADR 25: An aula-cloud install is private or public, and no link opens more

## Decision

Each install of aula-cloud has one setting, `VISIBILITY`: `private` (the default) or `public`.

| Install | Who watches a video from its link | What the web app lists with no sign-in |
| --- | --- | --- |
| Private | Members who signed in | Nothing: it asks for sign-in |
| Public | Anyone | The published videos |

On a public install, every link works for anyone: published, preview and upload links. The web app lists only the published videos to a person who did not sign in. It does not list branches, previews or uploads, but their links work when someone sends them. Members sign in to publish.

On a private install, every page and every link needs sign-in: the web app, the published video links (`/r/<repository>/<video>/`), the preview links (`/r/<repository>/@<commit>/<video>/`), the upload links (`/v/<id>/`) and the files of the media origin. A link that a member shares opens only for another member. A link that leaves the company shows nothing.

There is no share link, no unlisted link, and no token in a URL that lets a person without an account watch.

To show videos outside the team:

- **To everyone:** put them in a public install.
- **To one customer:** render the video as an MP4 and send the file.

## Why

A team shares links in chats, in Claude conversations and in artifacts. If a link opened the video, every link that was copied out of the company would be a leak, and nobody could see which links were out. With sign-in on every link, the only way out is a decision: a public install, or a file that a person exports.

One setting is enough. A per-repository or per-video visibility would need its own pages, its own checks and its own mistakes. A company that has public and private videos has two installs.

The reader and editor levels of the pages stay the same in both kinds of install. If private installs get separate reader and editor roles later, only the rule that gives each person a level changes.

## Consequences

- The media origin needs its own sign-in check. The app origin sends a member to the media origin with a short-lived grant, and the media origin keeps it in its own cookie for that site.
- The card in Claude (MCP Apps) opens each link in the browser, so the member signs in there as on any other link.
- Sending a video outside the company needs the MP4 render.
