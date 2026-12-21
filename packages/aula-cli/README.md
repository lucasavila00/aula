# @beff/aula-cli

The `aula` command of [aula](https://github.com/lucasavila00/aula): it runs chapter modules on the [`@beff/aula`](https://www.npmjs.com/package/@beff/aula) engine, checks and lints them, writes PNG pictures for review, exports MP4 videos, makes websites, and serves the web player, which narrates in the browser: aula-voice on WebAssembly.

`aula build` writes a website of the videos. With `--json-metadata` and `--thumbnails` it gives a host the cue keys and the PNGs. The separate `aula narrate` command makes the missing cues of [contract 1](../../docs/contracts/build-play.md).

It needs Node 26. Narration (aula-voice, the aula voices `aula/george`, `aula/dora-pt` and `aula/dora-es`) needs only Node. A voice id is `<provider>/<voice>`: `aula/<name>` or `phonon/<name>`. `aula export` needs ffmpeg. `aula --help` lists the commands. `reference/cli.md` of `@beff/aula-method` has the rest, and its `METHOD.md` has the setup.

The package has no model file and no music file: the first command that narrates or times a video downloads the narrator's weight file into the asset cache (`~/.cache/aula/assets/`, which `AULA_CACHE` moves), and a video's music bed downloads its stems there too. `reference/site.md` ("The model file") and `reference/narration.md` ("The music bed") of `@beff/aula-method` have the aula-voice release, the download and the music.

## Upgrading

Read [CHANGELOG.md](CHANGELOG.md) in this package for each release: it lists the breaking changes and the steps to migrate.

## Licenses

aula's own code is MIT; the engine includes eSpeak NG, GPL-3.0-or-later, so the package as a whole is MIT AND GPL-3.0-or-later. The engine component also has third-party code and data, with their own licenses, in `dist/licenses/`: eSpeak NG (GPL-3.0-or-later), misaki (Apache-2.0), spaCy (MIT), Skia PathOps (BSD-3-Clause) and the fonts Nunito Sans, JetBrains Mono and Noto Sans (SIL Open Font License 1.1). The bundle inlines MathJax and mhchemParser (Apache-2.0) and the `@jridgewell` packages (MIT); their licenses are in `dist/licenses/` too. `aula build` writes `aula-npm/third-party-licenses-<hash>.md` into each site, with the licenses of the packages in the page, and `aula-npm/third-party-licenses/` with the notices of the engine, the G2P data and the Phonon runtime. `dist/licenses/rust-crates-LICENSES.txt` and the site's `aula-npm/third-party-licenses/rust-crates-LICENSES-<hash>.txt` have the license texts of the Rust crates compiled into the engine wasm.
