# @beff/aula-method

The aula method: one way to make a narrated explainer video with [aula](https://github.com/lucasavila00/aula). It is a layer over the engine (`@beff/aula`) and the `aula` command (`@beff/aula-cli`). The engine never imports it.

| File | Contents |
| --- | --- |
| [skills/aula-video-research/SKILL.md](skills/aula-video-research/SKILL.md) | The skill `aula-video-research`: find the sources for a video, and save one file of word-for-word extracts for each source in `notes/<video>/`. It writes no script. |
| [skills/aula-video/SKILL.md](skills/aula-video/SKILL.md) | The skill `aula-video`: make a new video, or change a video that exists. It makes the earliest asset that is missing or rejected (sources, script, storyboard, animation), and each asset after it, and keeps the others. |
| [METHOD.md](METHOD.md) | What the two skills share: the assets of a video and the check of each one, the commands, the effort levels, when a new agent pays off, and the rewrites. |
| [RULES.md](RULES.md) | The rules for scripts, storyboards and pictures. |
| [REVIEW.md](REVIEW.md) | What blocks a review, what is polish, and the text review and the picture review: the checks of the script and storyboard, and of the animation. |
| `reference/` | The reference of aula: [chapters](reference/chapters.md), [the API](reference/api.md), [kits](reference/kits.md), [the commands](reference/cli.md), [narration](reference/narration.md), [the web app and a site](reference/site.md) and [contract 1 of aula-cloud](reference/cloud-build.md). A skill reads a file only when it needs it. |
| `src/` | ``paragraph`mechanism`({ sources })``, the paragraph of the method, `method`, the theme part of the rules of the method, and each rule for `aula check`. |

Each skill is a folder with its `SKILL.md`. It reads METHOD.md, RULES.md, REVIEW.md and `reference/` from the package. `npx -y @beff/aula-cli@latest install` installs the packages and links the skills into `.claude/skills/` and `.agents/skills/`.

A project writes a short skill that names the skill that it wraps (`aula-video`, `aula-video-research`, or both), and adds its sources, its guide, its extra rubric items and its gates. Its repository gives the theme part of the method in its `theme.ts` (`export default method`), and its kit can add its own rules in the `rules` of its theme, which adds up over the rules of the method. Refer to [How a project adds to the skills](METHOD.md#how-a-project-adds-to-the-skills).

## Upgrading

Read [CHANGELOG.md](CHANGELOG.md) in this package for each release: it lists the breaking changes and the steps to migrate.
