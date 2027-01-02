//! # What it is
//!
//! What a file of a video is, from its bytes: a picture of `m.Image`, a clip of `embed`, or a WAV file. It reads the header of
//! the file, and it knows which files aula takes and how large they can be.
//!
//! It is one crate because the engine, the page, the `aula` program and the servers of aula-cloud ask the same questions
//! about a file. They must get the same answer.
//!
//! # What it refuses
//!
//! - **The pixels of a picture.** They look right here, but the servers would then get the decoders of `aula-scene`.
//! - **To play a clip.** The browser and ffmpeg do it. Here is only its length, which is the one in its header, so each
//!   command has the same number.
//! - **The rules of the music.** A stem has one channel, one rate and the length of its loop: `aula-sound` has these rules.
//! - **The path of a file and the line of the chapter.** A problem is a text that fits after the path
//!   (`"a.png" is cut short: …`), and the caller has the path.
//!
//! It opens no file: the bytes come in, or a value that reads them.
//!
//! # What it exports
//!
//! | Item | Why it is here |
//! | --- | --- |
//! | `probe_picture`, `DrawablePicture` | The type and the size of a picture, or why aula cannot draw it. The engine needs the size before it places the picture |
//! | `PictureFormat` | Which format a picture has, by the start of its file. The check of a picture and its decoder (`aula-scene`) must say the same |
//! | `probe_clip`, `Clip` | Whether a file is a video, a sound or a picture, and its length. A clip can be large, so it reads the file in parts, and only those that say it |
//! | `FileUse` | The extensions and the most bytes of each use of a file: a picture, a clip, the picture of a sound, a font. The check, the engine, the commands and the site ask it the same question |
//! | `is_asset_file`, `extension` | Whether a path is a file of a scene. The check and the commands find the files of a project with it |
//! | `pcm_samples`, `Pcm` | A WAV file of 16-bit samples as it is, for the music |
//! | `speech_samples` | The WAV file that a speech server gives, as one channel. A server can give more channels or 32-bit samples |
//! | `pcm_wav`, `float_wav` | The WAV files that aula writes, with one channel: 16-bit for a person or a player, and 32-bit for ffmpeg, which makes the final file |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Make the pixels of a picture | `aula-scene` |
//! | Take the pictures of a video for ffmpeg, and show a clip | `aula-runtime` for a file, and the player for the page |
//! | Say what is wrong at the line of a chapter | `aula-engine` for a picture, `aula-runtime` for a clip |
//! | Read and write Opus | `aula-sound` |

mod bytes;
mod clip;
mod picture;
mod uses;
mod wav;

pub use clip::{Clip, probe_clip};
pub use picture::{DrawablePicture, PictureFormat, probe_picture};
pub use uses::{FileUse, extension, is_asset_file};
pub use wav::{Pcm, float_wav, pcm_samples, pcm_wav, speech_samples};

/// `bytes` in MB (1024² bytes), with one decimal, rounded up: a file that is over a limit never has the number of the
/// limit.
fn megabytes(bytes: u64) -> String {
    let tenths = (bytes * 10).div_ceil(1024 * 1024);
    format!("{}.{}", tenths / 10, tenths % 10)
}

#[cfg(test)]
mod tests {
    use super::megabytes;

    #[test]
    fn megabytes_have_one_decimal_rounded_up() {
        assert_eq!(megabytes(1024 * 1024), "1.0");
        assert_eq!(megabytes(1024 * 1024 + 1), "1.1");
        assert_eq!(megabytes(9_960_000), "9.5");
        assert_eq!(megabytes(10 * 1024 * 1024), "10.0");
    }
}
