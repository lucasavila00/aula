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

/// The content of a file of a bundler, for its name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BundledContent {
    /// A text, which can name other files of the bundler.
    Text(String),
    /// The SHA-256 of the bytes of a file that names no file, in hex.
    Sha256(String),
}

/// A file that a bundler wrote: its path, `<name>-<hash>.<ext>` with a hash of the bundler, and its
/// content.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BundledFile {
    /// The path from the folder of the bundle.
    pub path: String,
    /// The content.
    pub content: BundledContent,
}

/// A file of a bundler with its last name: its path, and its text with the last names of the files
/// that it names (none: a file with no text).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NamedFile {
    /// The path from the folder of the bundle.
    pub path: String,
    /// The text.
    pub text: Option<String>,
}

/// The hash in the names of the files of a circle, while their text is hashed.
const CIRCLE: &str = "00000000";

/// The path of a file of the bundler, `<name>-<hash>.<ext>`: the place of its hash.
fn hash_at(path: &str) -> Result<usize, Diagnostic> {
    path.rfind('.')
        .and_then(|dot| dot.checked_sub(HASH))
        .filter(|at| path.is_char_boundary(*at) && path[..*at].ends_with('-'))
        .ok_or_else(|| {
            Diagnostic::error(format!("the file {path} of the bundle has no hash in its name"))
                .code("site-page")
        })
}

/// Each place in `text` that names a file of the bundler (`<name>-<hash>.<ext>`), and the file of
/// `files` that it names. `files` has the files of each hash: files with the same content can have
/// the same hash and other names.
fn places_in(
    text: &str,
    paths: &[(&str, usize)],
    files: &BTreeMap<&str, Vec<usize>>,
) -> Vec<(usize, usize)> {
    text.match_indices('.')
        .filter_map(|(end, _)| {
            let start = end.checked_sub(HASH)?;
            let named = files.get(text.get(start..end)?)?;
            let found = named.iter().find(|file| {
                let (path, at) = paths[**file];
                let name = path[..at].rfind('/').map_or(0, |slash| slash + 1);
                // The bundler can write a letter of the name as an escape.
                (named.len() == 1 || text[..start].ends_with(&path[name..at]))
                    && text[..start].ends_with('-')
                    && text[end..].starts_with(&path[at + HASH..])
            })?;
            Some((start, *found))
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

/// The files `files` of a bundler with the hash of their content in their names, in the same order.
/// A file gets its name after each file that it names, so its text has the last names.
///
/// Files that name each other in a circle (a chapter imports the module of its video, which loads
/// the chapter), and a file that names itself, cannot have the hash of a text that has that hash.
/// The hash of such a file is of its text and of the texts of the circle, with `CIRCLE` as each
/// hash of the circle: new content in one of them still gives each of them a new name. The names
/// come from the content only, so the files that this function gives keep their names in it.
pub fn named_files(files: &[BundledFile]) -> Result<Vec<NamedFile>, Diagnostic> {
    let paths: Vec<(&str, usize)> = files
        .iter()
        .map(|file| hash_at(&file.path).map(|at| (file.path.as_str(), at)))
        .collect::<Result<_, _>>()?;
    let mut by_hash: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
    for (index, (path, at)) in paths.iter().enumerate() {
        by_hash.entry(&path[*at..*at + HASH]).or_default().push(index);
    }
    let mut hashes: Vec<Option<String>> = vec![None; files.len()];
    let mut texts: Vec<&str> = Vec::new();
    for (file, hash) in files.iter().zip(&mut hashes) {
        match &file.content {
            BundledContent::Text(text) => texts.push(text),
            BundledContent::Sha256(sha256) => {
                texts.push("");
                *hash = Some(sha256.clone());
            }
        }
    }
    let places: Vec<Vec<(usize, usize)>> =
        texts.iter().map(|text| places_in(text, &paths, &by_hash)).collect();
    // The files that wait for the fewest files are next: one file that names none without a hash,
    // or a circle, whose files all wait for the same files.
    while let Some(next) = (0..texts.len())
        .filter(|file| hashes[*file].is_none())
        .map(|file| waiting_for(file, &places, &hashes))
        .min_by_key(Vec::len)
    {
        let circle = places[next[0]].iter().any(|(_, named)| next.contains(named));
        if !circle {
            let file = next[0];
            hashes[file] = Some(sha256(renamed(texts[file], &places[file], &hashes).as_bytes()));
            continue;
        }
        for file in &next {
            hashes[*file] = Some(CIRCLE.to_owned());
        }
        let own: Vec<String> =
            next.iter().map(|file| renamed(texts[*file], &places[*file], &hashes)).collect();
        let mut all: Vec<&str> = own.iter().map(String::as_str).collect();
        all.sort_unstable();
        let all = all.concat();
        for (file, text) in next.iter().zip(&own) {
            hashes[*file] = Some(sha256(format!("{text}{all}").as_bytes()));
        }
    }
    Ok(files
        .iter()
        .enumerate()
        .map(|(index, file)| {
            let (path, at) = paths[index];
            let hash = hashes[index].as_deref().unwrap_or_default();
            NamedFile {
                path: format!("{}{}{}", &path[..at], &hash[..HASH], &path[at + HASH..]),
                text: match &file.content {
                    BundledContent::Text(text) => Some(renamed(text, &places[index], &hashes)),
                    BundledContent::Sha256(_) => None,
                },
            }
        })
        .collect())
}

/// The files of `code` with their names (`named_files`): each file imports the packages that the
/// player provides from their modules, and names its source map and the other files by their last
/// names.
pub fn named_code(code: &SiteCode) -> Result<NamedCode, Diagnostic> {
    let provided: Vec<NamedText> = code
        .provided
        .iter()
        .map(|(package, exports)| {
            NamedText::new(&provided_file(package), provided_module(package, exports))
        })
        .collect();
    let mut maps: Vec<NamedText> = Vec::new();
    let mut files: Vec<BundledFile> = Vec::new();
    for one in &code.files {
        let at = hash_at(&one.path)?;
        let (name, rest) = (&one.path[..at - 1], &one.path[at + HASH..]);
        let map = NamedText::new(&format!("{name}{rest}.map"), one.map.clone());
        let up = match one.path.matches('/').count() {
            0 => "./".to_owned(),
            depth => "../".repeat(depth),
        };
        let links: Vec<(String, String)> = code
            .provided
            .iter()
            .zip(&provided)
            .map(|((package, _), module)| (package.clone(), format!("{up}{}", module.path)))
            .collect();
        let text = link_bundle(&one.code, &links).replace(
            &format!("{}{rest}.map", &one.path[at - 1..at + HASH]),
            &format!("{rest}-{}.map", &map.sha256[..HASH]),
        );
        files.push(BundledFile { path: one.path.clone(), content: BundledContent::Text(text) });
        maps.push(map);
    }
    let files = named_files(&files)?
        .into_iter()
        .zip(maps)
        .map(|(NamedFile { path, text }, map)| {
            let text = text.unwrap_or_default();
            let sha256 = sha256(text.as_bytes());
            (NamedText { path, text, sha256 }, map)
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
        // The names come from the content: the files with their last names keep them.
        let last: Vec<BundledFile> = after
            .iter()
            .map(|(file, _)| BundledFile {
                path: file.path.clone(),
                content: BundledContent::Text(file.text.clone()),
            })
            .collect();
        for (file, again) in after.iter().zip(named_files(&last).unwrap()) {
            assert_eq!(file.0.path, again.path);
            assert_eq!(Some(&file.0.text), again.text.as_ref());
        }
        // The entry is not in the circle: its name has the hash of its text.
        assert!(after[0].0.path.contains(&after[0].0.sha256[..8]), "{after:?}");
    }
}
