# Contract 1 of aula-cloud

aula-cloud runs one command of the aula of a video to build it: `aula cloud-build`. The command,
its `result.json`, its narration requests and the files of the cloud voice are contract 1. A
release of aula-cloud keeps every contract number that an older aula can write. The numbers that
an aula can write are in `aula cloud-build --contracts`, one for each line.

## The command

```sh
aula cloud-build --contract 1 --narration http://narration --base <base site folder> --out <folder>
```

- `--contract <n>` gives the contract number to write. This aula writes `1`.
- `--narration <url>` gives the narration service of the build of aula-cloud.
- `--base <base site folder>` gives the folder of the base build to compare the changes with. It is
  the output folder of an earlier `aula cloud-build`, its `site` folder, a folder with a
  `snapshot.json` written by `aula check --snapshot`, or a repository folder to check. Without
  `--base`, every video is new.
- `--out <folder>` gives the output folder.
- `--contracts` prints the contract numbers that this aula can write, one for each line, and exits
  with 0 before it reads a repository.

The command runs in one process what `aula check`, `aula narrate`, `aula site` and `aula diff` do.
A failed check is not a failed command: its errors go into `result.json` and the command exits with
0. A wrong argument or a defect of aula stops the command with a non-zero exit code.

## The output

| File | What it has |
| --- | --- |
| `<folder>/site/` | The site, as `aula site` writes it, with the files of the cloud voice below. |
| `<folder>/result.json` | The contract number, the errors of the check, the snapshot videos, the changes and the time of each phase. |

`result.json` has these fields:

| Field | What it has |
| --- | --- |
| `contract` | The contract number that the output follows: `1`. |
| `errors` | One object for each error of the check: `video`, `chapter` (the number of the chapter, counting the title card as 0, or `null` for the video or the repository), `message` and `fix` (the fix text, or `null`). The list is empty when the check passed. |
| `videos` | The videos of the snapshot of the check: each video with `id`, `title`, `head`, and `chapters` of `id`, `heading`, `fingerprint` and `items` (`kind`, `seconds`, `text` and, for a move, `timing`). The list is empty when the check failed. |
| `changes` | What `aula diff` gives: `aula` (the two aula versions when they differ, or `null`) and `videos` (each video with `id`, `state`, `whole`, `head` and `chapters`). It is `null` when the check failed. |
| `times` | The time of each phase in milliseconds: `check`, `narration`, `site` and `diff`. A phase that did not run is `0`. |

When the check failed, the command writes no `<folder>/site/` and no finished cue.

## The narration of contract 1

The narration uses the protocol below, as it is. The aula of the video computes the hash of each
cue, and the Worker of aula-cloud never computes it.

### The build side

| Request | Answer |
| --- | --- |
| `GET /voice` | The voice of the cue keys, as text: `cloud/voice`, the model and the speaker of the language of the install. |
| `POST /cues` with `{ build, cues }` | `{ missing }`: the hashes of the cues whose finished cue the service does not have. `build` is the build of aula that made them; `cues` is the hash of each cue. |
| `POST /speech` with a sentence, as text | Its speech, a 24 kHz WAV file. |
| `PUT /cue/<hash>` | Stores the finished cue of the hash. The service accepts only a hash of the `missing` list of this build. |

The hash of a cue is 64 lowercase hexadecimal characters. The `build` and `cues` bodies of
`POST /cues` and its answer `{ missing }` have Beff types that the CLI and the Worker of aula-cloud
share. The CLI parses each answer with them, and the Worker parses each request with them.

### The player side

| File or place | What it has |
| --- | --- |
| `<meta name="aula-voice" content="cloud/voice">` in each HTML page | The player uses the cloud cues. |
| `aula-cloud-voice.json` at the root of the site | The voice and the cues of the site: `voice`, `build` and `cues` (the hash of each cue of the site). |
| `aula-cue/<hash>` at the root of the site | One finished cue. The build writes each finished cue that it made. |

The site of `aula cloud-build` has the meta tag in each HTML page, its `aula-cloud-voice.json` and
each finished cue that the build made at `aula-cue/<hash>`.
