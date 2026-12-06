---
"@beff/aula-cli": patch
---

`aula web` / `aula site` take a project or playlist folder as the root (cwd by default, or the folder argument). There is no project-list config and no kit-vs-project discovery: point the command at that folder, not at a monorepo root that also holds kits (#656).
