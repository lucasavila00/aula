# @beff/aula-cli

The `aula` command of [aula](https://github.com/lucasavila00/aula): it runs chapter modules on the [`@beff/aula`](https://www.npmjs.com/package/@beff/aula) engine, checks and lints them, writes PNG pictures for review, exports MP4 videos, makes websites, and serves the web player, which narrates in the browser: aula-voice on WebAssembly.

`aula build` writes a website of the videos. With `--json-metadata` and `--thumbnails` it gives a host the cue keys and the PNGs. The separate `aula narrate` command makes the missing cues of [contract 1](../../docs/contracts/build-play.md).

## The program

aula is a native program for Linux (x64 and arm64) and for macOS 15 or later on Apple silicon. On Windows it runs in WSL. This package does not have the program: its `aula` command runs `aula-<version>` from `PATH`, where `<version>` is the version of the package. The program and its SHA-256 are in the [GitHub release](https://github.com/lucasavila00/aula/releases) of the version. When the program is not there, the command prints its address and what to do.

The package also has the web player of the version (`dist/web/`), for a host such as aula-cloud.

The `aula` command of the package needs Node 26 or later. `aula export` needs ffmpeg. `aula --help` lists the commands. `reference/cli.md` of `@beff/aula-method` has the rest, and its `METHOD.md` has the setup.

The package has no model file and no music file: the first command that narrates or times a video downloads the narrator's weight file into the asset cache (`~/.cache/aula/assets/`, which `AULA_CACHE` moves), and a video's music bed downloads its stems there too. `reference/site.md` ("The model file") and `reference/narration.md` ("The music bed") of `@beff/aula-method` have the aula-voice release, the download and the music.

## Upgrading

Read [CHANGELOG.md](CHANGELOG.md) in this package for each release: it lists the breaking changes and the steps to migrate.

## Licenses

aula's own code is MIT; the engine includes eSpeak NG, GPL-3.0-or-later, so the package as a whole is MIT AND GPL-3.0-or-later. The licenses of the packages in the player are in `dist/web/site/aula-npm/third-party-licenses-<hash>.md`. `third-party-licenses/` next to it has the notices of the engine (eSpeak NG, misaki, spaCy, Skia PathOps, the fonts and the Rust crates), of the G2P data and of the Phonon runtime. `aula build` writes the same files into each site.
