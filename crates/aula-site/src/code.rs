//! The names of the files of a site that have a hash of their content, and the code of the bundles
//! with those names. The code of a file names other files, so a file gets its name after each file
//! that it names has one.

use std::collections::BTreeMap;

use aula_diagnostic::Diagnostic;
use sha2::{Digest, Sha256};

use crate::files::{SiteCode, link_bundle, provided_file, provided_module};

/// The length of the hash in the name of a file: the bundler and `hashed_name` have the same, so
/// a new name moves no column of a source map.
const HASH: usize = 8;

/// The SHA-256 of `bytes`, in hex.
pub fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The path of a file with the content `bytes`: `path` with the first 8 hex digits of its SHA-256
/// before the extension, `<name>-<hash>.<ext>`.
pub fn hashed_name(path: &str, bytes: &[u8]) -> String {
    with_hash(path, &sha256(bytes))
}

/// `path` with the first digits of `sha256` before its extension.
pub fn with_hash(path: &str, sha256: &str) -> String {
    let hash = &sha256[..HASH];
    let name = path.rfind('/').map_or(0, |at| at + 1);
    match path[name..].rfind('.') {
        Some(dot) => format!("{}-{hash}{}", &path[..name + dot], &path[name + dot..]),
        None => format!("{path}-{hash}"),
    }
}

/// A text file of the code, ready to write: its path from the folder of the code, its text, and
/// the SHA-256 of the text.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NamedText {
    /// The path from the folder of the code.
    pub path: String,
    /// The text.
    pub text: String,
    /// The SHA-256 of the text, in hex.
    pub sha256: String,
}

impl NamedText {
    fn new(path: &str, text: String) -> NamedText {
        let sha256 = sha256(text.as_bytes());
        NamedText { path: with_hash(path, &sha256), text, sha256 }
    }
}

/// The code of the repository's bundle with the names of a site.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NamedCode {
    /// The module of each package that the player provides, in the order of `SiteCode::provided`.
    pub provided: Vec<NamedText>,
    /// Each file and its source map, in the order of `SiteCode::files`.
    pub files: Vec<(NamedText, NamedText)>,
}

/// The path `path` of a file of the bundler, `<name>-<hash>.js`, as `<name>.js` and its hash.
fn bundled_path(path: &str) -> Result<(String, &str), Diagnostic> {
    path.strip_suffix(".js")
        .and_then(|name| name.rsplit_once('-'))
        .filter(|(_, hash)| hash.len() == HASH && hash.is_ascii())
        .map(|(name, hash)| (format!("{name}.js"), hash))
        .ok_or_else(|| {
            Diagnostic::error(format!("the file {path} of the bundle has no hash in its name"))
                .code("site-page")
        })
}

/// Each place in `text` that names a file of the bundler (`-<hash>.js`), and the file of `files`
/// (by its hash) that it names.
fn named_files(text: &str, files: &BTreeMap<&str, usize>) -> Vec<(usize, usize)> {
    text.match_indices(".js")
        .filter_map(|(end, _)| {
            let start = end.checked_sub(HASH)?;
            let dash = start.checked_sub(1)?;
            if text.as_bytes()[dash] != b'-' {
                return None;
            }
            files.get(text.get(start..end)?).map(|file| (start, *file))
        })
        .collect()
}

/// `text` with the hash of each file that has a name in `hashes` in place of the hash of the
/// bundler.
fn renamed(text: &str, places: &[(usize, usize)], hashes: &[Option<String>]) -> String {
    let mut out = text.to_owned();
    for (start, file) in places {
        if let Some(hash) = &hashes[*file] {
            out.replace_range(*start..*start + HASH, &hash[..HASH]);
        }
    }
    out
}

/// The files that `from` names and that have no hash yet, again and again, `from` too, in order.
fn waiting_for(
    from: usize,
    places: &[Vec<(usize, usize)>],
    hashes: &[Option<String>],
) -> Vec<usize> {
    let mut found = vec![from];
    let mut at = 0;
    while let Some(file) = found.get(at).copied() {
        for (_, next) in &places[file] {
            if hashes[*next].is_none() && !found.contains(next) {
                found.push(*next);
            }
        }
        at += 1;
    }
    found.sort_unstable();
    found
}

/// The files of `code` with their names: each file imports the packages that the player provides
/// from their modules, names its source map and the other files by their new names, and has the
/// hash of its text in its own name.
///
/// Files that import each other in a circle (a chapter imports the module of its video, which
/// loads the chapter) cannot each have the hash of the text that names the others. The hash of such
/// a file is of its text and of the texts of the circle, with the names of the bundler in the
/// circle: new content in one of them still gives each of them a new name.
pub fn named_code(code: &SiteCode) -> Result<NamedCode, Diagnostic> {
    let provided: Vec<NamedText> = code
        .provided
        .iter()
        .map(|(package, exports)| {
            NamedText::new(&provided_file(package), provided_module(package, exports))
        })
        .collect();
    let paths: Vec<(String, &str)> =
        code.files.iter().map(|one| bundled_path(&one.path)).collect::<Result<_, _>>()?;
    let by_hash: BTreeMap<&str, usize> =
        paths.iter().enumerate().map(|(index, (_, hash))| (*hash, index)).collect();
    let mut maps: Vec<NamedText> = Vec::new();
    let mut texts: Vec<String> = Vec::new();
    for (one, (path, hash)) in code.files.iter().zip(&paths) {
        let map = NamedText::new(&format!("{path}.map"), one.map.clone());
        let up = match path.matches('/').count() {
            0 => "./".to_owned(),
            depth => "../".repeat(depth),
        };
        let links: Vec<(String, String)> = code
            .provided
            .iter()
            .zip(&provided)
            .map(|((package, _), module)| (package.clone(), format!("{up}{}", module.path)))
            .collect();
        texts.push(
            link_bundle(&one.code, &links)
                .replace(&format!("-{hash}.js.map"), &format!(".js-{}.map", &map.sha256[..HASH])),
        );
        maps.push(map);
    }
    let places: Vec<Vec<(usize, usize)>> =
        texts.iter().map(|text| named_files(text, &by_hash)).collect();
    let mut hashes: Vec<Option<String>> = vec![None; texts.len()];
    // The files that wait for the fewest files are next: one file that names none without a hash,
    // or a circle, whose files all wait for the same files.
    while let Some(next) = (0..texts.len())
        .filter(|file| hashes[*file].is_none())
        .map(|file| waiting_for(file, &places, &hashes))
        .min_by_key(Vec::len)
    {
        let own: Vec<String> =
            next.iter().map(|file| renamed(&texts[*file], &places[*file], &hashes)).collect();
        let circle = places[next[0]].iter().any(|(_, named)| next.contains(named));
        let found: Vec<String> = own
            .iter()
            .map(|text| {
                if circle {
                    sha256(format!("{text}{}", own.concat()).as_bytes())
                } else {
                    sha256(text.as_bytes())
                }
            })
            .collect();
        for (file, hash) in next.iter().zip(found) {
            hashes[*file] = Some(hash);
        }
    }
    let files = maps
        .into_iter()
        .enumerate()
        .map(|(index, map)| {
            let text = renamed(&texts[index], &places[index], &hashes);
            let hash = hashes[index].clone().unwrap_or_default();
            let sha256 = sha256(text.as_bytes());
            (NamedText { path: with_hash(&paths[index].0, &hash), text, sha256 }, map)
        })
        .collect();
    Ok(NamedCode { provided, files })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::CodeOutput;

    #[test]
    fn a_name_has_the_hash_before_the_extension() {
        assert_eq!(hashed_name("a.b/logo.dark.svg", b"abc"), "a.b/logo.dark-ba7816bf.svg");
    }

    fn output(path: &str, code: &str) -> CodeOutput {
        CodeOutput {
            path: path.into(),
            module: None,
            imports: vec![],
            inputs: vec![],
            code: code.into(),
            map: "{}".into(),
        }
    }

    fn code(chapter: &str) -> SiteCode {
        SiteCode {
            entry: "index-AAAAAAAA.js".into(),
            files: vec![
                output(
                    "index-AAAAAAAA.js",
                    "import \"./chunk-BBBBBBBB.js\";\n//# sourceMappingURL=index-AAAAAAAA.js.map\n",
                ),
                output("chunk-BBBBBBBB.js", "() => import(\"./a/one-CCCCCCCC.js\");\n"),
                output("a/one-CCCCCCCC.js", chapter),
            ],
            lazy: vec![],
            provided: vec![],
            media: vec![],
        }
    }

    #[test]
    fn a_file_names_the_other_files_by_the_hash_of_their_final_text() {
        let named = named_code(&code("export default 1;\n")).unwrap();
        for (file, map) in &named.files {
            assert_eq!(file.path[file.path.len() - 11..file.path.len() - 3], file.sha256[..8]);
            assert_eq!(map.path[map.path.len() - 12..map.path.len() - 4], map.sha256[..8]);
        }
        let [index, chunk, one] = named.files.as_slice() else { panic!("{named:?}") };
        assert_eq!(
            index.0.text,
            format!("import \"./{}\";\n//# sourceMappingURL={}\n", chunk.0.path, index.1.path)
        );
        assert_eq!(chunk.0.text, format!("() => import(\"./{}\");\n", one.0.path));
    }

    #[test]
    fn files_that_import_each_other_get_new_names_together() {
        let circle = |rest: &str| {
            let text = format!("import \"../chunk-BBBBBBBB.js\";{rest}\n");
            named_code(&code(&text)).unwrap().files
        };
        let (before, after) = (circle(""), circle("//"));
        for (old, new) in before.iter().zip(&after) {
            assert_ne!(old.0.path, new.0.path);
        }
        assert_eq!(after[1].0.text, format!("() => import(\"./{}\");\n", after[2].0.path));
        assert_eq!(after[2].0.text, format!("import \"../{}\";//\n", after[1].0.path));
        // The entry is not in the circle: its name has the hash of its text.
        assert!(after[0].0.path.contains(&after[0].0.sha256[..8]), "{after:?}");
    }
}
