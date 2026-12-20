# Contract 1 of aula-cloud: `aula build`

aula-cloud runs one command of the aula of a video to build it: `aula build`. The command, its
metadata file, its narration requests and the files of the cloud voice are contract 1. A release of
aula-cloud keeps every contract number that an older aula can write. The first release with this
command is 0.43.0.

## The command

```sh
aula build --json-metadata aula-build.json --narration http://narration
```

- `--json-metadata <file>` writes the metadata file of contract 1 to `<file>`. Without it, the
  command writes no metadata file.
- `--narration <url>` narrates the cloud voice through that service and adds the cloud voice files
  to the site. Without it, no narration step runs.
- The repository is the current folder, or the folder that `--repository <folder>` names.
- The command runs in one process what `aula check`, `aula narrate` and `aula site` do. It writes
  the site into `dist/` of the current folder. A draft video is skipped.

A failed check is not a failed command: the metadata file has the errors, the command writes no
site, and it exits with 0. A wrong argument or a defect of aula stops the command with a non-zero
exit code. There is no diff in the metadata: aula-cloud diffs two snapshots when it needs the
changes of a draft.

Before the command runs, aula-cloud refuses an aula older than 0.43.0 with one line:
`aula 0.41.0 has no aula build: use aula 0.43.0 or later`. It also refuses a metadata file whose
contract number it does not know: `aula <version> writes contract <n>: this install reads up to <m>:
update aula-cloud`.

## The metadata file

The metadata file is JSON. It has these fields:

| Field | What it has |
| --- | --- |
| `contract` | The contract number that the output follows: `1`. |
| `errors` | One object for each error of the check: `video`, `chapter` (the number of the chapter, counting the title card as 0, or `null` for the video or the repository), `message` and `fix` (the fix text, or `null`). The list is empty when the check passed. |
| `videos` | The ids of the videos of the snapshot: a list of strings. The list is empty when the check failed. |
| `snapshot` | The snapshot of the check, or `null` when the check failed. It has `aula` (the version of aula that made the snapshot) and `videos`: each video with `id`, `title` and `head` (the fingerprint of its head), and `chapters`: each chapter with `id`, `heading`, `fingerprint` (the fingerprint of its scene, script and files) and `items`: each line with `kind`, `seconds`, `text` and, for a move, `timing`. |
| `times` | The time of each phase in milliseconds: `check`, `narration` and `site`. A phase that did not run is `0`. |

The `errors`, `videos`, `snapshot` and times types and the narration bodies below have Beff types
that the CLI and the Worker of aula-cloud share. The CLI parses each narration answer with them, the
Worker parses the metadata file and each narration request with them.

## The narration of contract 1

The narration uses the protocol below, as it is. The aula of the video computes the hash of each
cue, and the Worker of aula-cloud never computes it.

| Request to `--narration` | Answer |
| --- | --- |
| `GET /voice` | The voice of the cue keys, as text: the voice id, the model and the speaker of the language of the install. |
| `GET /narrator` | The voice id of the language of the install, as text: `cloud-aura2/pandora` (`en`), `cloud-aura2/aquila` (`es`) or `cloud-gemini/kore` (`pt-BR`). |
| `POST /cues` with `{ build, cues }` | `{ missing }`: the hashes of the cues whose finished cue the service does not have. `build` is the build of aula that made them; `cues` is the hash of each cue. |
| `POST /speech` with a sentence, as text | Its speech, a 24 kHz WAV file. |
| `PUT /cue/<hash>` | Stores the finished cue of the hash. The service accepts only a hash of the `missing` list of this build. |

The hash of a cue is 64 lowercase hexadecimal characters.

## The files of the cloud voice in the site

With `--narration`, the site has the cloud voice. Without it, the site is the plain site of
`aula site` and has none of these files.

| File or place | What it has |
| --- | --- |
| `"narrator"` in the page data of each HTML page | The voice id of `GET /narrator`. The player offers this voice, starts with it, and "Use recommended" gives it. A voice that the viewer picked stays. Without `--narration`, it is `null`. |
| `aula-cloud-voice.json` at the root of the site | The voice and the cues of the site: `voice`, `build` and `cues` (the hash of each cue of the site). |
| `aula-cue/<hash>` at the root of the site | One finished cue. The build writes each finished cue that it made. |

In aula-cloud, the media origin answers these paths from the site record and the finished cues in
R2; its stored site tar leaves these copies out.
