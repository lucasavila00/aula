# ADR 48: a URL has no state of the browser

## Decision

The path of a URL says which page to show. A query (`?name=value`) is for a question to the server, for example the text of a search. The state of the page in the browser never goes in the URL: not in the path, not in the query and not in the fragment (the part after `#`).

This is for the web app of aula-cloud and for the player.

| What | Where it is |
| --- | --- |
| A project, a draft, a commit, a file, a video | The path |
| The text of a search, a filter of its results | The query |
| The open tab | The browser |
| The position in a list | The browser |
| The time of a video | The browser |
| The open slide, the Markdown view and the chapter of an article | The browser |

The parameters of a protocol, for example OAuth, git and the grant of a video, are not state of the page. They stay in the query.

## Why

- A change of the URL is a visit to a page: the server makes all its data again, and a video can load again from zero. A click on a tab needs none of this.
- The server must read and check each parameter, and the sign-in must keep it.

## Consequences

- A load of the page shows its first tab, the start of its list, the start of its video, its first slide and the top of its article.
- A link cannot open a tab, a time of a video, a slide or a chapter. When people need a link to something, it is a page, with its own path.
