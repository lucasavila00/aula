# aula

aula is the tool that a coding agent uses to make narrated explainer videos. You ask the agent for a video. The agent writes it with aula. You watch it in the browser.

## Install

Tell your coding agent:

```text
Install the aula skills from https://github.com/lucasavila00/aula/tree/main/packages/aula-method
```

The agent installs the packages and the tools that aula needs.

## Make a video

Ask your agent for the research and then the video, for example:

```text
Research how a bank run starts, then make an aula video that explains it to people who know nothing about banks. Keep it under five minutes. Save the sources in notes/bank-run/, and list them and the open questions when the video is ready.
```

When the video is ready, the agent gives you the address of `aula web`. Watch it there, and ask for changes in plain words. [Ask for a video](./docs/humans/ask-for-a-video.md) has the other ways to ask.

## Watch

[![The aula player on "From Request to Video": the picture of the first chapter, and the chapters in the side column](./docs/player.png)](https://lucasavila00.github.io/aula/from-request-to-video/)

Watch the videos made with aula: https://lucasavila00.github.io/aula/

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
| [Examples](./docs/agents/examples.md)               | The example videos and what each one shows.                                      |
| [Development](./docs/agents/development.md)         | The repository layout, the checks and the releases.                              |
| [Known issues](./docs/agents/known-issues.md)       | Limits that we keep for now. Do not report them again.                           |
| [METHOD.md](./packages/aula-method/METHOD.md)       | The assets of a video and the check of each one, with the skills `aula-video-research` and `aula-video`. |
| [RULES.md](./packages/aula-method/RULES.md)         | The rules for scripts, storyboards and pictures.                                 |
| [REVIEW.md](./packages/aula-method/REVIEW.md)       | The review rubric: what blocks and what is polish.                               |

Read [AGENTS.md](./AGENTS.md) to contribute.
