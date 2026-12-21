<img src="packages/aula-engine/src/mark.svg" alt="" width="64" height="64">

# aula

Narrated explainer videos, made by your AI agent. You ask the agent for a video. You watch it, and ask for changes in plain words. You write no code.

[![The aula player on "From Request to Video": a picture of the chapter "Words and pictures together", the captions, and the chapters in the side column](./docs/player.png)](https://lucasavila00.github.io/aula/en/from-request-to-video/)

Watch the videos made with aula at https://lucasavila00.github.io/aula/, in [English](https://lucasavila00.github.io/aula/en/), [Português](https://lucasavila00.github.io/aula/pt-br/) and [Español](https://lucasavila00.github.io/aula/es/).

## Install

Tell your agent (for example Claude Code on your computer, or Claude in a chat):

```text
Install aula: npx -y @beff/aula-cli@latest install
```

The agent installs the packages and the tools that aula needs.

## Make a video

Ask your agent for a video, for example:

```text
Research the 2008 financial crisis and make a 5-minute aula video that
explains it to someone with no finance background.
Use the aula-video skill.
```

Then you get the video. On your computer, the agent gives you a link (`aula web`), and the video plays in your browser. In a chat, the agent gives you an MP4 file with captions (`aula export`).

Watch it, and tell the agent what to change. [The docs](https://lucasavila00.github.io/aula/docs/) have the ways to ask, to change and to share.

## For a team

With [aula-cloud](./packages/aula-cloud/README.md), your whole team makes videos with Claude and keeps them in one place: each video has a link to share, and the team sees each change before it is published. It is free, open source and self-hosted.

## Languages and licenses

**English is free for any use, commercial too.** aula is MIT, and every English voice (`aula/george` and the 25 Phonon 31M voices) is Apache-2.0. A video in English has no limit.

**Brazilian Portuguese and Spanish:** the aula voices (`aula/dora-pt` and `aula/dora-es`) are Apache-2.0, with no limit. The Phonon 40M voices (12 for Portuguese, 25 for Spanish) are CC BY-NC 4.0: a video narrated with one of them may not be used commercially, and aula shows this notice on every frame of it: "Voice: Phonon 40M by Gradium (CC BY-NC 4.0). Not for commercial use."

| Language             | aula voice (`aula/<name>`)    | Phonon voices                               |
| -------------------- | ----------------------------- | ------------------------------------------- |
| English              | `aula/george`, Apache-2.0, free for any use | Phonon 31M, Apache-2.0, free for any use |
| Brazilian Portuguese | `aula/dora-pt`, Apache-2.0, free for any use | Phonon 40M, CC BY-NC 4.0, non-commercial |
| Spanish | `aula/dora-es`, Apache-2.0, free for any use | Phonon 40M, CC BY-NC 4.0, non-commercial |

## For agents

The agent that makes a video reads `@beff/aula-method`. npm ships it at the version of the code.

| File | Contents |
| --- | --- |
| [The skills](./packages/aula-method/skills/) | `aula-video-research` finds the sources of a video. `aula-video` makes or changes a video. |
| [METHOD.md](./packages/aula-method/METHOD.md) | The assets of a video and the check of each one, the commands and the setup. |
| [RULES.md](./packages/aula-method/RULES.md) | The rules for scripts, storyboards and pictures. |
| [REVIEW.md](./packages/aula-method/REVIEW.md) | The review rubric: what blocks and what is polish. |
| [reference/](./packages/aula-method/reference/) | Chapters, the API, kits, the commands, narration, the web app and a site. |

Read [AGENTS.md](./AGENTS.md) to contribute.
