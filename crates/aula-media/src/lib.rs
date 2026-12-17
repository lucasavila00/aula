//! What a file of a video is, from its bytes: a picture of `m.Image` (`probe_picture`) or a
//! clip of `embed` (`probe_clip`), and the extensions that each use of a file takes (`FileUse`). Each reads only the header: its format, its size or its
//! length, and why aula cannot use it.
//!
//! It is a separate crate because the CLI and the web app give the same bytes and get the same
//! answer: the length is the one in the header, so every command gets the same number. A
//! problem is a text that fits after the path of the file (`"a.png" is cut short: …`).
//! The WAV files that aula reads and writes itself are here too (`stem_samples`, `float_wav`).
//! Not here: decoding of the files of a video. The renderer decodes the pictures, and the export
//! and the browser play the clips.

mod bytes;
mod clip;
mod picture;
mod uses;
mod wav;

pub use clip::{Clip, MAX_CLIP_BYTES, probe_clip};
pub use picture::{MAX_PICTURE_BYTES, MAX_PICTURE_PIXELS, Picture, probe_picture};
pub use uses::{FileUse, extension};
pub use wav::{float_wav, stem_samples};

/// `bytes` in MB (1024² bytes), with one decimal, rounded half up.
pub fn megabytes(bytes: usize) -> String {
    let mib = 1024 * 1024;
    let tenths = (bytes as u128 * 20 + mib as u128) / (2 * mib as u128);
    format!("{}.{}", tenths / 10, tenths % 10)
}

/// The problem of a file over `limit` bytes.
fn too_big(size: usize, limit: usize) -> String {
    format!("is {} MB, and the limit is {} MB", megabytes(size), megabytes(limit))
}

#[cfg(test)]
mod tests {
    use super::megabytes;

    #[test]
    fn megabytes_have_one_decimal() {
        assert_eq!(megabytes(1024 * 1024), "1.0");
        assert_eq!(megabytes(1_049_000), "1.0");
        assert_eq!(megabytes(9_960_000), "9.5");
        // 1.25 MB is a tie: it goes up, as JavaScript's toFixed does.
        assert_eq!(megabytes(1024 * 1024 * 5 / 4), "1.3");
        assert_eq!(megabytes(10 * 1024 * 1024), "10.0");
    }
}
