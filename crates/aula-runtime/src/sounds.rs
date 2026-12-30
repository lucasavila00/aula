//! The page that plays the files of `aula speak` and of `aula music`: `index.html`, next to the files.

use std::path::Path;

use aula_sounds_page::{SoundList, sounds_page};

use crate::Files;
use crate::chapters::Failed;
use crate::draw::write;
use crate::host::read;

/// The built page, from the entry of the program.
pub const SOUNDS_PAGE: &str = "../web/sounds/sounds.html";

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
