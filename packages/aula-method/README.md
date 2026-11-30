# @beff/aula-method

The aula method: one way to make a narrated explainer video with [aula](https://github.com/lucasavila00/aula). It is a layer over the engine (`@beff/aula`) and the `aula` command (`@beff/aula-cli`). The engine never imports it.

| File | Contents |
| --- | --- |
| [SKILL.md](SKILL.md) | The production steps for agents: write, review the text, narrate, animate, review the pictures, polish, watch. |
| [RULES.md](RULES.md) | The rules for scripts, storyboards and pictures. |
| [REVIEW.md](REVIEW.md) | What blocks a review, what is polish, and the steps of the text and picture reviews. |
| `index.ts` | `paragraph({ sources, mechanism, labels })`: the checks of the rules that a program can check. |
| `sources.ts` | `missingSources(projects, { root, theme, exists })`: each path in a paragraph's `sources` that is not a file of the workspace. |

A project writes a short skill that says "follow the aula skill", and adds its sources, its guide, its extra rubric items and its gates. Its kit can wrap `paragraph` to add its own checks. Refer to [Kits](https://github.com/lucasavila00/aula/blob/main/docs/agents/kits.md#editorial-rules).
