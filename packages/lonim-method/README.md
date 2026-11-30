# @beff/lonim-method

The lonim method: one way to make a narrated explainer video with [lonim](https://github.com/lucasavila00/lonim). It is a layer over the engine (`@beff/lonim`) and the `lonim` command (`@beff/lonim-cli`). The engine never imports it.

| File | Contents |
| --- | --- |
| [SKILL.md](SKILL.md) | The production steps for agents: write, review the text, narrate, animate, review the pictures, polish, render. |
| [RULES.md](RULES.md) | The rules for scripts, storyboards and pictures. |
| [REVIEW.md](REVIEW.md) | What blocks a review, what is polish, and the steps of the text and picture reviews. |
| `index.ts` | `paragraph({ sources, mechanism, labels })`: the checks of the rules that a program can check. |

A project writes a short skill that says "follow the lonim skill", and adds its sources, its guide, its extra rubric items and its gates. Its kit can wrap `paragraph` to add its own checks. Refer to [Kits](https://github.com/lucasavila00/lonim/blob/main/docs/kits.md#editorial-rules).
