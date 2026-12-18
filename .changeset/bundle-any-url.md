---
"@beff/aula-cli": patch
---

A video bundle has the same bytes at every URL. Its code imports the packages of the player from a module of its own bundle, never from a path of the site, so the site list can give a bundle folder at any path or on another host. A source map is served as `application/json`.
