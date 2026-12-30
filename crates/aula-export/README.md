# aula-export

<!-- cargo-rdme start -->

The plan of the MP4 file of a video, for `aula export` and `aula export-cloud`.

| Module | What it has |
| --- | --- |
| `saved` | The times of the video, from the files that a build saved |
| `plan` | The frames, the captions and the clips of each chapter, and the arguments of each ffmpeg |

It is a separate crate because an export reads the saved files of a video and does not check it. It opens no file and starts
no program: `aula-runtime` draws the frames and runs ffmpeg.

<!-- cargo-rdme end -->
