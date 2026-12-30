//! The plan of the MP4 file of a video, for `aula export` and `aula export-cloud`.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `saved` | The times of the video, from the files that a build saved |
//! | `plan` | The frames, the captions and the clips of each chapter, and the arguments of each ffmpeg |
//! | `srt` | The captions as the text of an SRT file |
//!
//! It opens no file and starts no program: `mp4` draws the frames and runs ffmpeg.

pub mod plan;
pub mod saved;
mod srt;
