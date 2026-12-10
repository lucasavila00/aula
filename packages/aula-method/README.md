# @beff/aula-method

The aula method: one way to make a narrated explainer video with [aula](https://github.com/lucasavila00/aula). It is a layer over the engine (`@beff/aula`) and the `aula` command (`@beff/aula-cli`). The engine never imports it.

| File | Contents |
| --- | --- |
| [skills/aula-video-research/SKILL.md](skills/aula-video-research/SKILL.md) | The skill `aula-video-research`: find the sources for a video, and save one file of word-for-word extracts for each source in `notes/<video>/`. It writes no script. |
| [skills/aula-video-new/SKILL.md](skills/aula-video-new/SKILL.md) | The skill `aula-video-new`: make a new video, from step 0 to step 9, at the effort level of the request. |
| [skills/aula-video-edit/SKILL.md](skills/aula-video-edit/SKILL.md) | The skill `aula-video-edit`: make the changes that the person asks for in a video that exists, then do only the checks that these changes need. |
| [skills/aula-video-polish/SKILL.md](skills/aula-video-polish/SKILL.md) | The skill `aula-video-polish`: raise the quality of a video that exists, with no specific request. It runs the reviews of the target effort level again on the video as it is. |
| [METHOD.md](METHOD.md) | What the four skills share: the roles, the effort levels, the commands, the steps, the briefs and the loop limits. |
| [RULES.md](RULES.md) | The rules for scripts, storyboards and pictures. |
| [REVIEW.md](REVIEW.md) | What blocks a review, what is polish, and the steps of the text and picture reviews. |
| `index.ts` | ``paragraph`mechanism`({ sources })``: the checks of the rules that a program can check. |

Each skill is a folder with its `SKILL.md`. It reads METHOD.md, RULES.md and REVIEW.md from the package. To let the agent find the skills, link the four folders into the skills folder of the agent (refer to [Set up a repository](METHOD.md#set-up-a-repository)).

A project writes a short skill that names the skill that it wraps (`aula-video-new`, `aula-video-edit`, `aula-video-polish`, `aula-video-research`, or more than one), and adds its sources, its guide, its extra rubric items and its gates. Its kit can wrap `paragraph` to add its own checks. Refer to [Kits](https://github.com/lucasavila00/aula/blob/main/docs/agents/kits.md#the-skills-of-the-method) and [How a project adds to the skills](METHOD.md#how-a-project-adds-to-the-skills).
