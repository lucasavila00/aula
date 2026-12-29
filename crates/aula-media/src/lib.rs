//! What a file of a video is, from its bytes: a picture of `m.Image` (`probe_picture`) or a
//! clip of `embed` (`probe_clip`). Each reads only the header: its format, its size in pixels or its
//! length, and why aula cannot use it. A clip can be large, so `probe_clip` reads the file in parts. `FileUse` has the extensions and the most bytes of each use of a file.
//!
//! It is a separate crate because the engine reads the pictures, and the program the clips. The length of a clip
//! is the one in its header, so every command gets the same number. A
//! problem is a text that fits after the path of the file (`"a.png" is cut short: …`).
//! The WAV files that aula reads and writes itself are here too (`stem_samples`, `speech_samples`, `float_wav`, `pcm_wav`).
//! Not here: decoding of the files of a video. The renderer decodes the pictures, and the export
//! and the browser play the clips.

mod bytes;
mod clip;
mod picture;
mod uses;
mod wav;

pub use clip::{Clip, probe_clip};
pub use picture::{Picture, probe_picture};
pub use uses::{FileUse, extension, is_asset_file};
pub use wav::{float_wav, pcm_wav, speech_samples, stem_samples};

/// `bytes` in MB (1024² bytes), with one decimal.
fn megabytes(bytes: u64) -> String {
    format!("{:.1}", bytes as f64 / f64::from(1024 * 1024))
}

#[cfg(test)]
mod tests {
    use super::megabytes;

    #[test]
    fn megabytes_have_one_decimal() {
        assert_eq!(megabytes(1024 * 1024), "1.0");
        assert_eq!(megabytes(1_049_000), "1.0");
        assert_eq!(megabytes(9_960_000), "9.5");
        assert_eq!(megabytes(10 * 1024 * 1024), "10.0");
    }
}
