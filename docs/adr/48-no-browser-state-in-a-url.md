# ADR 48: A URL has no state of the browser

This is for the web app of aula-cloud and for the player.

| What | Where it is |
| --- | --- |
| Which page to show: a project, a draft, a video | The path |
| A question to the server, for example the text of a search | The query |
| The open tab, the place in a list, the open slide, the chapter of an article, the time of the video | The browser, and never the URL |

A change of the URL is a visit to a page: the server makes all its data again.

- When people need a link to something, it is a page with its own path.

## The one exception

A link inside aula-cloud can have the paragraph where a video starts: `?at=<chapter>.<number>` ([ADR 57](57-a-link-has-a-paragraph-not-a-time.md)). The page reads it one time, when it opens, and removes it from the address bar at once. Nothing writes it again.
