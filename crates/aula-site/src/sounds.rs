//! The page that plays the files of `aula speak` and of `aula music`. A person opens it from the disk.

use aula_diagnostic::Diagnostic;
use serde::Serialize;
use ts_rs::TS;

use crate::escape_html;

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

/// The page of `list`, from the built page `template`.
///
/// # Errors
///
/// `template` is another file.
pub fn sounds_page(template: &str, list: &SoundList) -> Result<String, Diagnostic> {
    let data = serde_json::to_string(list).map_err(|error| Diagnostic::error(error.to_string()))?;
    let parts = [
        ("{{aula:title}}", escape_html(&list.title)),
        // The end of the element is not in the data.
        ("{{aula:sounds}}", data.replace('<', "\\u003c")),
    ];
    let mut page = String::new();
    let mut rest = template;
    for (slot, value) in parts {
        let (before, after) = rest
            .split_once(slot)
            .ok_or_else(|| Diagnostic::error(format!("the page of the sounds has no {slot}")))?;
        page.extend([before, &value]);
        rest = after;
    }
    page.push_str(rest);
    Ok(page)
}
