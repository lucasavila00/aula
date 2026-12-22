<img src="packages/aula-engine/src/mark.svg" alt="" width="64" height="64">

# aula

Narrated explainer videos, made by your AI agent.

<p>
  <a href="https://lucasavila00.github.io/aula/en/from-request-to-video/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/player-dark.webp">
      <img src="docs/player-light.webp" alt="The video From Request to Video in the aula player. A person and an agent stand before the four assets of a video: the sources, the script, the storyboard and the animation. Under them are the captions, and at the right is the list of the chapters.">
    </picture>
  </a>
</p>

**[Play the video: From Request to Video](https://lucasavila00.github.io/aula/en/from-request-to-video/)** · 6 chapters, made with aula

You ask for a video. You watch it, and ask for changes in plain words. You write no code.

To start, tell your agent:

```text
Install aula: npx -y @beff/aula-cli@latest install
```

For example Claude Code, Codex or Cursor on your computer, or Claude in a chat.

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
