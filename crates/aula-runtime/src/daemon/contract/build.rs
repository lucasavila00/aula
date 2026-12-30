//! The build id: the hash that the linker writes in a program file. Two files with the same id are the same program.

use std::fmt::Write;
use std::fs::File;
use std::io::{self, ErrorKind};
use std::path::Path;

use object::Object;
use object::read::ReadCache;

/// The build id of the program file `program`, as hexadecimal text: the GNU build id of a file for Linux, the `LC_UUID` of
/// a file for macOS. It reads the header and the note, and not the whole file.
///
/// # Errors
///
/// The file does not open. It is no program, or it has no build id (`ErrorKind::InvalidData`).
pub fn build_id(program: &Path) -> io::Result<String> {
    let invalid = |why: String| io::Error::new(ErrorKind::InvalidData, why);
    let of_object = |error: object::Error| invalid(format!("{}: {error}", program.display()));
    let cache = ReadCache::new(File::open(program)?);
    let file = object::File::parse(&cache).map_err(of_object)?;
    let gnu = file.build_id().map_err(of_object)?.map(<[u8]>::to_vec);
    let id = match gnu {
        Some(id) => Some(id),
        None => file.mach_uuid().map_err(of_object)?.map(|id| id.to_vec()),
    };
    let id = id.ok_or_else(|| invalid(format!("{} has no build id", program.display())))?;
    let mut text = String::new();
    for byte in id {
        write!(text, "{byte:02x}").map_err(io::Error::other)?;
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    use std::env;

    use super::*;

    #[test]
    fn a_program_has_a_build_id_and_a_text_has_none() {
        let id = build_id(&env::current_exe().expect("this program")).expect("an id");
        assert!(id.len() >= 32 && id.chars().all(|digit| digit.is_ascii_hexdigit()), "{id}");
        let text = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        assert_eq!(build_id(&text).expect_err("no id").kind(), ErrorKind::InvalidData);
    }
}
