# ADR 23: aula-cloud builds ahead; a bundle and a site do not

## Context

A bundle and a site of `aula site` go to any static host. A file that is made from other files of the bundle, such as the Markdown of a video, can be wrong for the code beside it, and each host would serve it. The player can make it from the code when a person asks for it.

aula-cloud is a server of its own. It builds each commit (the build of each commit in a Container) and keeps the result. It knows which files a result came from.

## Decision

| Where | Made ahead of time |
| --- | --- |
| A bundle (`aula-bundle.json`, `code/`, `media/`) | Nothing that the player can make from the code: no Markdown, no picture, no audio. |
| A site of `aula site` | The same. The page makes each view in the browser ([ADR 04](04-web-and-site.md)). |
| aula-cloud | Anything that a page or a tool needs: for example the Markdown of each video, the diff of a branch and the result of `aula check`. It makes them in the build of a commit and stores them beside that build. |

A build of aula-cloud is complete or it fails. A build that the install stopped (`stopped`, [ADR 39](39-cloud-pipeline-states.md)) has no results, as a failed one. It narrates, renders and exports everything that a page, a tool or a download needs (the cues of the cloud voice, the MP4 of each video) before it passes. A commit that has links has all of its results. No page, card or tool has a "loading", "rendering" or partial state for a built commit, and no code branches on one.

A result that aula-cloud stores belongs to one commit. A new commit gets a new build and new results. aula-cloud does not put a stored result into a bundle.

## Why

A bundle and a site have no server, so a file made ahead of time is one more file that can be stale. aula-cloud has a server that builds each commit, so a stored result is as current as its build, and a page that shows it does not run the engine for each view.
