---
"@beff/aula-cli": minor
---

The web app keeps no speech. The narrator is fast enough, so a cache of speech does not help.

- `aula web` and the Pages site narrate the cues again after each edit, each reload and each change of narrator.
- The build worker no longer writes the folder `narrated-cues` in the origin private file system (OPFS) of the page.

Migration:

- A browser that used an older version can still have the folder `narrated-cues` in the OPFS of the page's origin. aula does not read it. To delete it, clear the site data of the page's origin in the browser (for example: Settings, Privacy, Site data), or run this in the page's console: `await (await navigator.storage.getDirectory()).removeEntry("narrated-cues", { recursive: true })`.
