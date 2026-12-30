//! The page that plays the files of `aula speak` and of `aula music`. A person opens it from the disk.
//!
//! `sounds_page` puts the data of the page (`SoundList`) in the page that `packages/aula-player` built. The page reads the
//! data with the TypeScript types of `src/bin/sounds-page-types.rs`.
//!
//! It is a separate crate because the page is not a page of a website. `aula-runtime` writes the page, but `pnpm install`
//! runs the program with the types, and a program of `aula-runtime` would then build V8 on each install.

use aula_diagnostic::Diagnostic;
use html_escape::encode_double_quoted_attribute;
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

/// The page of `list`, from the built page `template`.
///
/// # Errors
///
/// `template` is another file.
pub fn sounds_page(template: &str, list: &SoundList) -> Result<String, Diagnostic> {
    let data = serde_json::to_string(list).map_err(|error| Diagnostic::error(error.to_string()))?;
    let parts = [
        ("{{aula:title}}", encode_double_quoted_attribute(&list.title).into_owned()),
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
