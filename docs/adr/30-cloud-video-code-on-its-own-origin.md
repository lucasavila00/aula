# ADR 30: The video code of aula-cloud runs on its own origin, in a frame of the app

## Decision

An install of aula-cloud has two origins:

| Origin | Setting | Serves |
| --- | --- | --- |
| The app | `APP_URL` | The web app, the MCP server, the git URLs and the video links (`/r/…`) |
| The media origin | `MEDIA_URL` | The built sites of the repositories (`/s/<site>/…`): their HTML, JavaScript, media and the player |

The two must be different origins. The Worker refuses a deploy where they are the same.

A person sees only the app. A video link is a page of the app: the app's top bar, and the video in a frame whose source is the media origin. The address bar keeps the app's URL.

The media origin has its own sign-in (ADR 25): the app gives the frame a short-lived grant for one site, which the media origin trades once for its own cookie.

## Why

A built site runs JavaScript that comes from the repository: code that an agent wrote. On the app's origin, that code would run as the signed-in person. It could read the session, call the app as them, publish or delete, and read other repositories.

A separate origin is the browser's own wall. The video code cannot read the app's cookies or call the app with them, whatever it does. GitHub serves user files from `githubusercontent.com`, and Google from `googleusercontent.com`, for the same reason.

The frame keeps the two origins an implementation detail. A person who opens, shares or bookmarks a video sees one domain. The app draws the top bar, so each video has the same bar, from the release of aula-cloud, whatever aula version built it.

## Consequences

- An install needs two hostnames (two custom domains of the same Worker).
- The media cookie must work in a frame of another site: `SameSite=None; Secure; Partitioned`.
- A grant is in the frame's URL for one request only. It works once, and the media origin then drops it from the URL.
- Nothing of the app is served from the media origin, and nothing of a site is served from the app origin.
