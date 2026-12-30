//! The data of the page that plays the files of `aula speak` and of `aula music`. A person opens the page from the disk.

use serde::Serialize;
use ts_rs::TS;

/// The id of the element with the [`SoundList`] of the page.
pub const SOUNDS_ID: &str = "aula-sounds";

/// The sounds of a folder.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct SoundList {
    /// The title of the page.
    pub title: String,
    /// The sounds, in their order.
    pub sounds: Vec<SoundFile>,
}

/// A sound of a [`SoundList`].
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SoundFile {
    /// Its path from the page, with `/`.
    pub file: String,
    /// The id of the voice or of the music track.
    pub name: String,
    /// What it says, or the words for the music.
    pub text: String,
    /// The line of the source, or the seed. A phrase of `aula speak --text` has none.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub from: Option<String>,
    /// Its length.
    pub seconds: f64,
}
