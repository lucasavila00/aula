//! The check of a file that a chapter uses: a picture, a clip or a font.

use crate::bindings::aula::engine::types::Diagnostic;

/// The check of the file `path` for `used` (see `check-file` in the WIT).
pub(crate) fn check_file(used: &str, path: &str, size: Option<u64>) -> Result<(), Diagnostic> {
    let Some(given) = aula_media::FileUse::named(used) else {
        return Err(crate::convert::err_code(
            format!("no use of a file is named {used}"),
            None,
            "fault",
        ));
    };
    let (what, taken, path) = (given.what(), given.takes(path), quoted(path));
    if !taken {
        let message = format!("{used}: {path} is not {what}");
        return Err(crate::convert::err_code(
            message,
            Some(&format!("give {used} {what}")),
            "asset-kind",
        ));
    }
    let Some(size) = size else {
        let hint = "add the file, or correct the path of its import";
        return Err(crate::convert::err_code(
            format!("{used}: no file {path}"),
            Some(hint),
            "asset-missing",
        ));
    };
    match given.too_big(size) {
        Some(problem) => {
            Err(crate::convert::err_code(format!("{used}: {path} {problem}"), None, "asset-file"))
        }
        None => Ok(()),
    }
}

/// `s` as a JSON string (`JSON.stringify`).
pub(crate) fn quoted(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_use_of_a_file_takes_its_kinds() {
        assert!(check_file("m.Image", "pictures/a.PNG", Some(1)).is_ok());
        let kind = check_file("m.Image", "clips/a.mp4", Some(1)).unwrap_err();
        assert_eq!(kind.code.as_deref(), Some("asset-kind"));
        assert_eq!(
            kind.message,
            "m.Image: \"clips/a.mp4\" is not a picture: PNG, JPEG, WebP, GIF or SVG"
        );
        assert_eq!(
            kind.hint.as_deref(),
            Some("give m.Image a picture: PNG, JPEG, WebP, GIF or SVG")
        );
        assert!(check_file("embed", "a.webm", Some(1)).is_ok());
        assert_eq!(
            check_file("embed image", "a.gif", Some(1)).unwrap_err().message,
            "embed image: \"a.gif\" is not the picture of a sound: PNG or JPEG"
        );
        assert!(check_file("fonts", "f.otf", Some(1)).is_ok());
        let missing = check_file("fonts", "fonts/f.ttf", None).unwrap_err();
        assert_eq!(missing.code.as_deref(), Some("asset-missing"));
        assert_eq!(missing.message, "fonts: no file \"fonts/f.ttf\"");
        assert_eq!(
            missing.hint.as_deref(),
            Some("add the file, or correct the path of its import")
        );
        // The kind comes first: a file of the wrong kind is that error, there or not.
        assert_eq!(
            check_file("embed", "a.png", None).unwrap_err().code.as_deref(),
            Some("asset-kind")
        );
        // The limit of each use: a file of that size is right, and one more byte is an error.
        for (used, path, limit) in [
            ("m.Image", "a.png", 10),
            ("embed", "a.mp4", 50),
            ("embed image", "a.png", 50),
            ("fonts", "a.ttf", 10),
        ] {
            let bytes = limit * 1024 * 1024;
            assert!(check_file(used, path, Some(bytes)).is_ok());
            assert!(check_file(used, path, Some(bytes + 1)).is_err());
            let large = check_file(used, path, Some(bytes + 512 * 1024)).unwrap_err();
            assert_eq!(large.code.as_deref(), Some("asset-file"));
            assert_eq!(
                large.message,
                format!("{used}: \"{path}\" is {limit}.5 MB, and the limit is {limit}.0 MB")
            );
            assert_eq!(large.hint, None);
        }
    }
}
