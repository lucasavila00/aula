<img src="packages/aula-engine/src/mark.svg" alt="" width="64" height="64">

# aula

Narrated explainer videos, made by your coding agent. You ask the agent for a video. The agent writes it with aula. You watch it in the browser.

[![The aula player on "From Request to Video": a picture of the chapter "Words and pictures together", the captions, and the chapters in the side column](./docs/player.png)](https://lucasavila00.github.io/aula/en/from-request-to-video/)

Watch the videos made with aula at https://lucasavila00.github.io/aula/, in [English](https://lucasavila00.github.io/aula/en/), [Português](https://lucasavila00.github.io/aula/pt-br/) and [Español](https://lucasavila00.github.io/aula/es/).

## Install

Tell your coding agent:

```text
Install the aula skills from https://github.com/lucasavila00/aula/tree/main/packages/aula-method
```

The agent installs the packages and the tools that aula needs.

## Make a video

Ask your agent for a video, for example:

```text
Research the 2008 financial crisis and make a 5-minute aula video that
explains it to someone with no finance background.
Use the aula-video skill.
```

When the video is ready, the agent gives you the address of `aula web`. Watch it there, and ask for changes in plain words. [Ask for a video](./docs/humans/ask-for-a-video.md) has the other ways to ask.

In Claude chat (claude.ai and the apps), the agent cannot give you an address to open. You get a video file instead, with the captions in the picture, and no player.

## Languages and licenses

**English is free for any use, commercial too.** aula is MIT, and every English voice (`aula/aula` and the 25 Phonon 31M voices) is Apache-2.0. A video in English has no limit.

**Brazilian Portuguese and Spanish:** `aula/aula` is Apache-2.0, with no limit. The Phonon 40M voices (12 for Portuguese, 25 for Spanish) are CC BY-NC 4.0: a video narrated with one of them may not be used commercially, and aula shows this notice on every frame of it: "Voice: Phonon 40M by Gradium (CC BY-NC 4.0). Not for commercial use."

| Language             | `aula/aula`                  | Phonon voices                               |
| -------------------- | ---------------------------- | ------------------------------------------- |
| English              | Apache-2.0, free for any use | Phonon 31M, Apache-2.0, free for any use    |
| Brazilian Portuguese | Apache-2.0, free for any use | Phonon 40M, CC BY-NC 4.0, non-commercial    |
| Spanish | Apache-2.0, free for any use | Phonon 40M, CC BY-NC 4.0, non-commercial  |

## Documentation

### For people

| Page                                                 | Contents                                                  |
| ---------------------------------------------------- | --------------------------------------------------------- |
| [What aula is](./docs/humans/what-is-aula.md)         | What aula does for you, and what the agent does.          |
| [Set up](./docs/humans/set-up.md)                     | The skills, and where your sources are.                   |
| [Ask for a video](./docs/humans/ask-for-a-video.md)   | What to tell the agent.                                   |
| [Watch the video](./docs/humans/watch.md)             | Watch in `aula web`, ask for changes, and finish.         |

### For agents

| Page                                                | Contents                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------------- |
| [Getting started](./docs/agents/getting-started.md) | Install the packages and tools, make and check a first video.                    |
| [Chapters](./docs/agents/chapters.md)               | `AulaChapter`, `paragraph`, `say`, `show`, `s.play`, and the timing rules.       |
| [API](./docs/agents/api.md)                         | The `m` namespace, the differences from Manim CE, and what `m` does not have.    |
| [Kits](./docs/agents/kits.md)                       | Components, options, themes, domain checks and kit tests.                        |
| [CLI](./docs/agents/cli.md)                         | Every command, its options and its output.                                       |
| [Narration](./docs/agents/narration.md)             | The narrator (aula-voice), the requirements, word timings and reproducibility.   |
| [Web app](./docs/agents/web.md)                     | `aula web`, `aula site`, the narrator and the model file.          |
| [Fixtures](./docs/agents/fixtures.md)               | The fixture videos and what each one shows.                                      |
| [Development](./docs/agents/development.md)         | The repository layout, the checks and the releases.                              |
| [Known issues](./docs/agents/known-issues.md)       | Limits that we keep for now. Do not report them again.                           |
| [METHOD.md](./packages/aula-method/METHOD.md)       | The assets of a video and the check of each one, with the skills `aula-video-research` and `aula-video`. |
| [RULES.md](./packages/aula-method/RULES.md)         | The rules for scripts, storyboards and pictures.                                 |
| [REVIEW.md](./packages/aula-method/REVIEW.md)       | The review rubric: what blocks and what is polish.                               |

Read [AGENTS.md](./AGENTS.md) to contribute.
