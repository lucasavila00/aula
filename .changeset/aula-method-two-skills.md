---
"@beff/aula-method": minor
---

The aula skill is now two skills:

- `aula-video-new` makes a new video, from step 0 to step 9, at the effort level of the request. The default level is `normal`.
- `aula-video-improve` continues, changes or polishes a video that exists. It runs `aula check`, then the text and picture reviews of the target level on the video as it is, then the fixes, the polish and the watch. It keeps no state: it does the reviews again. A change of the script or the pictures goes through the reviews for the changed paragraphs only.

Each skill is a folder: `skills/aula-video-new/SKILL.md` and `skills/aula-video-improve/SKILL.md`. The steps that both skills use are in `METHOD.md`. The package has no `SKILL.md` at its root now.

To update a project skill:

1. Replace each path `node_modules/@beff/aula-method/SKILL.md` with the path of the skill that it wraps, for example `node_modules/@beff/aula-method/skills/aula-video-new/SKILL.md`.
2. Name the skill: "follow the skill `aula-video-new`". A project skill for both jobs names both skills, and says which request goes to which skill.
3. If you linked the old skill into the skills folder of your agent, link the two new folders in its place. Keep them in the package: they read `METHOD.md`, `RULES.md` and `REVIEW.md` from it.
