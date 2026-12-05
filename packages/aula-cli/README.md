# @beff/aula-cli

The `aula` command of [aula](https://github.com/lucasavila00/aula): it runs chapter modules on the [`@beff/aula`](https://www.npmjs.com/package/@beff/aula) engine, checks and lints them, writes PNG pictures for review, exports MP4 videos, makes project zips, and serves the web player, which narrates in the browser: aula-voice on WebAssembly.

It needs Node 24. Narration (aula-voice) needs only Node. `aula export` needs ffmpeg. Refer to [CLI](https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md) for the commands and [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md) for the setup.

The package has no model file. The first command that narrates or times a video (`preview`, `timeline`, `export`, `aula web`) downloads the narrator's model into `~/.cache/aula/models/aula-voice/`: the raw model of aula-voice's release [v0.2.2](https://github.com/lucasavila00/aula-voice/releases/tag/v0.2.2) (`model.f16-text-fp32.safetensors` and `config.json`, approximately 21 MB). The CLI checks the SHA-256 of each file, makes the engine's weight file (`aula-voice-<hash>.avw`, hash = first 12 hex digits of its SHA-256) from them, and checks its SHA-256 too. `aula web` narrates in the browser: it serves that file to its page from the same folder. The [model card](https://github.com/lucasavila00/aula-voice/releases/download/v0.2.2/MODEL_CARD.md) has the license of the model, its sources and its training data, and their attribution.

## Licenses

aula's own code is MIT; the engine includes eSpeak NG, GPL-3.0-or-later, so the package as a whole is MIT AND GPL-3.0-or-later. The engine component also has third-party code and data, with their own licenses, in `dist/licenses/`: eSpeak NG (GPL-3.0-or-later), misaki (Apache-2.0), spaCy (MIT) and the fonts Nunito Sans, JetBrains Mono and Noto Sans (SIL Open Font License 1.1).
