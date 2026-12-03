---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

A playlist: the folder names set the order of the videos, and the web app numbers them.

- A folder name can start with an order prefix: digits and a hyphen (`01-`, `20-`). The videos are sorted by the number of the prefix, then by the name. A folder with no prefix comes last, in name order.
- The prefix is not part of the name of the project: `01-from-request-to-video/` is `from-request-to-video`, in `aula check`, in the web app and in the zip name. Two projects with the same name are an error that names the two folders.
- A folder with no `index.ts` whose subfolders have `index.ts` is a section. The web app shows its name as a heading above its videos. The search goes one level deep, and it skips `node_modules` and the folders whose name starts with `.`.
- The list of videos is numbered: "1. From Request to Video". At the end of a video, a "Next" button chooses the next video. It does not start alone.
- A folder that has `index.ts` is one project. The web app no longer lists the projects of its subfolders.
- SKILL.md tells agents to give a video of a set the next free order prefix, and not to write a number in the title.
