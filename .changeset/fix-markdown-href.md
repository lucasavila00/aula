---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The MD link of the view switch (and the Markdown alternate link in the head of each page) pointed at `<video>/index.md` from the site root, so from a page below the root it landed on a doubled path (`<video>/article/<video>/index.md`) and 404ed on a deployed site. Each href is now built from the site root of its context — absolute from the router's basepath in the app, like the Video and Article links, and relative to its page (or absolute from `--base`) in the static head — so it resolves to `<video>/index.md` from the list, the player and the article alike.
