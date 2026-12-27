<img src="packages/aula-engine/src/mark.svg" alt="" width="64" height="64">

# aula

Narrated explainer videos, made by your AI agent.

<p>
  <a href="https://lucasavila00.github.io/aula/en/from-request-to-video/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/player-dark.webp">
      <img src="docs/player-light.webp" alt="The video From Request to Video in the aula player. A person watches a video about the Moon on a laptop, and the agent that made it is at the right of the laptop. Under them are the captions, and beside the video is the list of the chapters.">
    </picture>
  </a>
</p>

**[Play the video: From Request to Video](https://lucasavila00.github.io/aula/en/from-request-to-video/)** · 7 chapters, made with aula

You ask for a video. You watch it, and ask for changes in plain words. You write no code.

To start, tell your agent:

```text
Install aula: npx -y @beff/aula-cli@latest install
```

For example Claude Code, Codex or Cursor on your computer, or Claude in a chat.

## Languages and licenses

**A video is free for any use, commercial too.** aula is MIT, and its voices are Apache-2.0. aula has one voice for each language, which speaks in the browser and on your computer.

| Language             | Voice of aula  |
| -------------------- | -------------- |
| English              | `aula/george`  |
| Brazilian Portuguese | `aula/dora-pt` |
| Spanish              | `aula/dora-es` |

An [aula-cloud](docs/cloud/install.md) install also has the voices of its [speech server](docs/contracts/speech-server.md), a small HTTP server that you can write yourself.

## For agents

The agent that makes a video reads `@beff/aula-method`. npm ships it at the version of the code.

| File | Contents |
| --- | --- |
| [The skills](./packages/aula-method/skills/) | `aula-video-research` finds the sources of a video. `aula-video` makes or changes a video. |
| [METHOD.md](./packages/aula-method/METHOD.md) | The steps of the work and the check of each one, the commands and the setup. |
| [RULES.md](./packages/aula-method/RULES.md) | The rules for scripts, storyboards and pictures. |
| [REVIEW.md](./packages/aula-method/REVIEW.md) | The review rubric: what blocks and what is polish. |
| [reference/](./packages/aula-method/reference/) | Chapters, the API, kits, the commands, narration, the web app and a site. |

Read [AGENTS.md](./AGENTS.md) to contribute.
