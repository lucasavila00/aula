# ADR 43: A new version of a site loads in full

A site can get a new version while a person has a page of it open. The name of each file has a hash of its content, so the files of the new version have other names, and the server does not have the old files any more. The player and the web app of aula-cloud follow this ADR.

## Decision

### The version

| App | The version |
| --- | --- |
| The player | `version` in the data of each page: a hash of the template of the player and of the name of the site list. These name each file of the player and of the videos. The engine makes it when it writes a page (`player-page`). |
| The web app of aula-cloud | The version of its Inertia pages. |

### The router checks the version

When a person opens another page, the new page shows at once. At the same time the player asks the server for that page.

| Answer of the server | What the page does |
| --- | --- |
| The same version | It stays. |
| Another version | The browser loads the URL in full. |
| No answer | It stays. |

In the web app, Inertia does this check on each visit.

### A missing file sends an event

One function loads each file of the player, in the page and in a worker. When the file does not load, the function sends an event to the page. The page then does the same check for its own URL. An error of the code or of a clip of a video, and a site list that the player cannot read, start the same check.

- With another version, the page loads in full. The URL keeps the video, the view and the time.
- With the same version or no answer, the page shows the error.

In the web app, Vite sends the event, and the app makes an Inertia visit to its own URL.

### No loop

The page loads again one time for each version of the server. If the page still has the old version after that, it stays as it is.

## Why

- The full load is the only correct way to change the version: old code cannot read the data of a new player.
- A person does not lose the place in the video, and does not have to know what a version is.
- The check does not slow a move, because the page shows before the answer comes.
- Only the version of the server starts a full load. A file that is missing for another reason shows its error, so we can find the defect.
- The server does not have to keep the files of old versions.

## Where it does not apply

- `aula dev` sends each change to the open page. The page takes the new version with the change, so a move after an edit is not a full load.
- The card of a video in a chat has no page of its own on the server: it shows the error.
