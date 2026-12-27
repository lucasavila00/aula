# @beff/aula-cli

The `aula` command of [aula](https://github.com/lucasavila00/aula): it runs chapter modules on the [`@beff/aula`](https://www.npmjs.com/package/@beff/aula) engine, checks and lints them, writes PNG pictures for review, exports MP4 videos, makes websites, and serves the web player, which narrates in the browser: aula-voice on WebAssembly.

`aula build` writes a website of the videos. With `--prebuilt`, the website has the speech of the videos. With `--for-server` it gives a host the text of each sentence. The separate `aula narrate` command makes the missing speech, and `aula mix` makes the files that the player plays: [the contract](../../docs/contracts/build-play.md).

## The program

aula is a native program for Linux (x64 and arm64) and for macOS 15 or later on Apple silicon. On Windows it runs in WSL. npm installs the program with this package: it is in `@beff/aula-cli-<system>`, an optional dependency, and npm takes only that of your system. The `aula` command starts it. When it is not there, the command says what to run.

The program also has the web player of the version. `aula player <folder>` writes it into a folder, for a host such as aula-cloud.

The `aula` command of the package needs Node 22.15, or 24 or later. `aula export` needs ffmpeg. `aula --help` lists the commands. `reference/cli.md` of `@beff/aula-method` has the rest, and its `METHOD.md` has the setup.

The package has no model file and no music file: the first command that narrates or times a video downloads the narrator's weight file into the asset cache (`~/.cache/aula/assets/`, which `AULA_CACHE` moves), and a video's music bed downloads its stems there too. `reference/site.md` ("The model file") and `reference/narration.md` ("The music bed") of `@beff/aula-method` have the aula-voice release, the download and the music.

## Upgrading

Read [CHANGELOG.md](CHANGELOG.md) in this package: it lists the changes of each release.

## Licenses

aula's own code is MIT. The package of the program has the licenses of the other code in its folder `licenses/`. The player has the licenses of its own code: `third-party-licenses-<hash>.md`, and the folder `third-party-licenses/` for the engine (Skia PathOps, the fonts and the Rust crates). `aula build` and `aula player` write them with the player.
