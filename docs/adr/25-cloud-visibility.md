# ADR 25: An aula-cloud install is private

## Decision

Every install of aula-cloud is private. A person who signs in is a writer: they can see every page and every link and change things, for example publish. A request with no session goes to sign-in for a page, and gets 403 for a media file. The visibility setting is gone.

Sign-in covers every page and every link: the web app, the video links and the files of the media origin. The first folder of a path gives its kind. Two kinds are public:

| Kind | Path | What it has |
| --- | --- | --- |
| npm | `/aula-npm/<player id>/` and `/s/<site>/aula-npm/` of the media origin | The player of a build: the files of the npm package of the CLI. |
| CDN | `/aula-cdn/<key>` of the app and of the media origin | The files of aula's CDN: voice weights, taggers, music stems. The card in Claude reads them from the media origin. |

They are aula's own files and hold no video. Every other path is the content of a user. A link that a member shares opens only for another member. A link that leaves the company shows nothing.

There is no share link, no unlisted link, and no token in a URL that lets a person without an account watch.

To show videos outside the team, render the video as an MP4 and send the file.

## Why

A team shares links in chats, in Claude conversations and in artifacts. If a link opened the video, every link that was copied out of the company would be a leak, and nobody could see which links were out. With sign-in on every link, the only way out is a file that a person exports.

One rule is enough. The visibility setting had a reader level that only made sense when a link could open without an account. With no public links, every signed-in person has the same access.

A `visibility` field in `aula-cloud.jsonc` is refused as an unknown field. An install keeps no compatibility with the older format (ADR 27).

## Consequences

- The media origin needs its own sign-in check on every request, except the public paths. The app origin sends a member to the media origin with a short-lived grant, and the media origin keeps it in its own cookie for that site. The card in Claude has no cookie: it gets a signed path of one site for one hour (`/card/<token>/s/<id>/`) from the tool `watch`, which only the card can call.
- Anyone who has a public path can read its file: the player and the hosted files of an install are not secret.
- The media origin sends its private files with `Cache-Control: private`, and the public paths with `public`.
- Sending a video outside the company needs an export (#2104).
