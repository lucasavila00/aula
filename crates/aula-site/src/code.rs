//! The names of the files of a site that have a hash of their content.

use sha2::{Digest, Sha256};

/// The length of the hash in the name of a file. The files of the web apps have the same (`packages/aula-engine/scripts/bundled-names.ts`).
const HASH: usize = 8;

/// The SHA-256 of `bytes`, in hex.
pub fn sha256(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// The path of a file with the content `bytes`: `path` with the first 8 hex digits of its SHA-256
/// before the extension, `<name>-<hash>.<ext>`.
pub fn hashed_name(path: &str, bytes: &[u8]) -> String {
    let hash = &sha256(bytes)[..HASH];
    let name = path.rfind('/').map_or(0, |at| at + 1);
    match path[name..].rfind('.') {
        Some(dot) => format!("{}-{hash}{}", &path[..name + dot], &path[name + dot..]),
        None => format!("{path}-{hash}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_has_the_hash_before_the_extension() {
        assert_eq!(hashed_name("a.b/logo.dark.svg", b"abc"), "a.b/logo.dark-ba7816bf.svg");
    }
}
