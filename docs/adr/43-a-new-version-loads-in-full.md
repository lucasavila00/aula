# ADR 43: A new version of a site loads in full

A site can get a new version while a person has a page open. The files of the new version have [other names](44-each-name-has-a-hash.md), and a static site and the web app do not keep the old ones. Old code cannot read the data of a new version, so the page loads in full.

- **The player only sends events:** another page is open, or a file did not load.
- **The host of the page decides.** When it loads no other page, the player shows the error.
- **Only another version on the server starts a full load.** A file that is missing for another reason shows its error.
- A full load keeps the video and the view. The video starts again from its start.

| Host | What it does |
| --- | --- |
| A static site of `aula build` | It compares the version of the page with the server. It loads the page in full, one time for each version. A script in the head does the same when a page opens, because the browser can open an old page from its cache. |
| The web app of aula-cloud | Inertia compares the version on each visit. A missing file of the web app, or one in the frame of the player, starts such a visit. |
| The card in a chat | It asks for the player again, one time for each card that opens. |

The player in a frame never loads itself again.
