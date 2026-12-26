# ADR 43: A new version of a site loads in full

A site can get a new version while a person has a page of it open. The name of each file has a hash of its content ([ADR 44](44-each-name-has-a-hash.md)), so the files of the new version have other names. A static site and the web app of aula-cloud do not have the old files any more. aula-cloud keeps the files of each [built video](46-cloud-server.md#a-file-never-changes). The player and the web app of aula-cloud follow this ADR.

## Decision

### The player sends events

For a new version, the code of the player sends two events. (The comment button has its own message: [ADR 53](53-the-player-plays-the-web-app-does-the-rest.md).) It does not know what a version, a full load or a host is.

| Event          | When                                                                           | Data                                         |
| -------------- | ------------------------------------------------------------------------------ | -------------------------------------------- |
| `page-opened`  | The person opened another page. The page shows at once.                        | If the video plays.                          |
| `file-missing` | A file of the player or of the video did not load, in the page or in a worker. | The URL of the file, and if the video plays. |

The entry of the page gives the one handler of the events. While the handler works, the player holds its errors. The handler says if it puts another page in place of this one. If not, the player shows the errors.

### Each host has its own handler

The engine writes the host in the data of each page (`host`). The entry reads it and picks the handler.

| Host                              | Handler                                                                                                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A static site of `aula build`     | It asks the server for the version of the page, and loads the page in full when it is another version.                                                                                               |
| The page of a video in aula-cloud | For `file-missing`, it sends a [message](../contracts/build-play.md#the-messages-of-a-player-in-a-frame) to the web app, which asks the server for its version. Another page is a visit of the web app, which has the same check. The frame never loads itself again, and shows its error. |
| The card of aula-cloud in a chat  | For `file-missing`, it sends the same message to the card, which asks for the player again, one time for each card that opens. If a file is missing again, the card shows the error and the link to the app.               |

### The version on a static site

The version is a hash of the template of the player and of the name of the site list. These name the files of the player and of the videos, directly or through another file whose name also changes. Only the pages of a static site have it.

| Answer of the server           | What the page does                                                                                                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The same version, or no answer | It stays. A missing file shows its error.                                                                                                                                                                       |
| Another version                | It loads in full, one time for each version of the server. The URL keeps the video and the view. The video starts from its start ([ADR 48](48-no-browser-state-in-a-url.md)), and it plays if it played before. |

An inline script in the head does the same check when a file of the first load is missing, because the entry of the player can be that file.

### The version of the web app of aula-cloud

The version is the one of its Inertia pages, and Inertia checks it on each visit. A missing chunk of the web app and a message of the player use one function: an Inertia visit to the URL of the page. With another version, the server answers 409 and Inertia loads the page in full. With the same version, the page does not change.

## Why

- The full load is the only correct way to change the version: old code cannot read the data of a new player.
- A person does not have to know what a version is.
- The check does not slow a move, because the page shows before the answer comes.
- Only the version of the server starts a full load. A file that is missing for another reason shows its error, so we can find the defect.
- A frame cannot get a new page by itself: its URL has a grant that works one time. The page that shows it can.
- A static site and the web app of aula-cloud do not have to keep the files of old versions.
