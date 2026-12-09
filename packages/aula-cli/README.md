# @beff/aula-cli

The `aula` command of [aula](https://github.com/lucasavila00/aula): it runs chapter modules on the [`@beff/aula`](https://www.npmjs.com/package/@beff/aula) engine, checks and lints them, writes PNG pictures for review, exports MP4 videos, makes websites, and serves the web player, which narrates in the browser: aula-voice on WebAssembly.

It needs Node 24. Narration (aula-voice, the voice `aula/aula`) needs only Node. A voice id is `<provider>/<voice>`: `aula/aula` or `phonon/<name>`. `aula export` needs ffmpeg. Refer to [CLI](https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md) for the commands and [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md) for the setup.

The package has no model file.
The first command that narrates or times a video downloads the narrator's weight file (about 34 MB), made from aula-voice's release [v0.2.13](https://github.com/lucasavila00/aula-voice/releases/tag/v0.2.13).
Those commands are `check`, `script`, `timeline`, `preview`, `export` and `aula web`.
The CLI checks its SHA-256 and keeps it in `~/.cache/aula/assets/` (`AULA_CACHE` moves this folder).
The npm package has no model and no music file.
`aula web` narrates in the browser and serves that file to its page.
The [model card](https://github.com/lucasavila00/aula-voice/releases/download/v0.2.13/MODEL_CARD.md) has the license of the model, its sources and its training data, and their attribution.

The package has no music file.
The music beds come from the release [v0.1.0 of aula-ost](https://github.com/lucasavila00/aula-ost/releases/tag/v0.1.0): `export`, `aula web` and `aula site` download the 4 stems of a bed (1.7 MB each) and check the SHA-256 of each.
Music made with Magenta RealTime 2 (Google); the weights of the model are under CC BY 4.0. The aula-ost repository has the licenses and the credit.

## Licenses

aula's own code is MIT; the engine includes eSpeak NG, GPL-3.0-or-later, so the package as a whole is MIT AND GPL-3.0-or-later. The engine component also has third-party code and data, with their own licenses, in `dist/licenses/`: eSpeak NG (GPL-3.0-or-later), misaki (Apache-2.0), spaCy (MIT) and the fonts Nunito Sans, JetBrains Mono and Noto Sans (SIL Open Font License 1.1).
