# @beff/aula-cli

The `aula` command of [aula](https://github.com/lucasavila00/aula): it runs chapter modules on the [`@beff/aula`](https://www.npmjs.com/package/@beff/aula) engine, checks and lints them, writes PNG pictures for review, exports MP4 videos, makes project zips, and serves the web player with narration: Kokoro on MLX on Apple Silicon, else tiny-voca on WebAssembly.

It needs Node 24. On Apple Silicon, narration (Kokoro on MLX) also needs uv and Python 3.11. On other machines, narration (tiny-voca) needs only Node. `aula export` needs ffmpeg. Refer to [CLI](https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md) for the commands and [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md) for the setup.
