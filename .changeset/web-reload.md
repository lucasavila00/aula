---
"@beff/lonim-cli": minor
---

`lonim web` reloads when a file changes. The server watches the folders of the files that the page read, also linked packages such as the kit, and sends a typed `changed` event over server-sent events (`GET /changes`). The page bundles the workspace again, builds every chapter again (an unchanged chapter keeps its narration), replaces only the chapters whose narration or picture differs, and keeps the playback position, without a reload. The Pages build finds changes in the opened folder by polling.
