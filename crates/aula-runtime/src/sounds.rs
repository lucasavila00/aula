//! The page that plays the files of `aula speak` and of `aula music`: `index.html`, next to the files.

use std::path::Path;

use aula_contract::SoundList;
use aula_diagnostic::Diagnostic;
use html_escape::encode_double_quoted_attribute;

use crate::Files;
use crate::chapters::Failed;
use crate::draw::write;
use crate::host::read;

/// The built page, from the folder of the module of the program.
pub const SOUNDS_PAGE: &str = "../web/sounds/sounds.html";

/// The page of `list`, from the built page `template`.
///
/// # Errors
///
/// `template` is another file.
fn sounds_page(template: &str, list: &SoundList) -> Result<String, Diagnostic> {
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

/// Writes the page of `list` into the folder `out`, from the built page `template`: its path.
pub fn write_page(
    files: &dyn Files,
    template: &Path,
    out: &Path,
    list: &SoundList,
) -> Result<String, Failed> {
    let template = read(files, &template.to_string_lossy())?;
    let page = sounds_page(&String::from_utf8_lossy(&template), list)?;
    Ok(write(files, &out.join("index.html"), page.as_bytes())?)
}
