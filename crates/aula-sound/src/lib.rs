//! What a person hears in a video: the music, its mix with the voice, and the file of the final sound.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `music` | The music of a chapter: which instruments play, and how loud they are under the voice |
//! | `library` | The tracks of the music, and the pinned file of each instrument |
//! | `mix` | The music and the speech of a chapter as one sound, and the chapters one after the other |
//! | `loudness` | How loud a speech or a music is, as a person hears it |
//! | `resample` | A sound at another rate |
//! | `stretch` | A speech at another speed, with the same pitch |
//! | `opus` | The file of a final sound |
//!
//! It is a separate crate because the export, the page and the voice must give the same sound for the
//! same speech, and none of them runs a chapter for it. The times of the speech and of the clips come
//! from `aula-timing`, and the loops over the samples from `aula-kernels`. It has no voice and does no
//! I/O: the caller gives the samples of the speech and of the music.

pub mod library;
pub mod loudness;
pub mod mix;
pub mod music;
pub mod opus;
pub mod resample;
pub mod stretch;
