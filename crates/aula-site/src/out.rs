//! The output folder of `aula build`: the files that an earlier site wrote there and the folders
//! to remove when they are empty.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use aula_diagnostic::Diagnostic;

use crate::code::hashed_name;
use crate::files::earlier_files;

/// The files to remove from a folder before a site is written, and their parent folders: a folder is
/// removed only when it is empty.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SiteRemoval {
    /// The path of each file to remove, from the folder.
    pub files: BTreeSet<String>,
    /// The parent folders of the files. In the reverse order, each folder is before the one that holds it.
    pub folders: BTreeSet<PathBuf>,
}

/// True when `name` is the name of a site list: `site-<hash>.json`, its hash in lowercase hex.
pub fn is_list_name(name: &str) -> bool {
    let Some(id) = name.strip_prefix("site-").and_then(|rest| rest.strip_suffix(".json")) else {
        return false;
    };
    !id.is_empty() && id.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

/// The name of the site list with the text `list`: `site-<hash>.json`.
pub fn list_name(list: &str) -> String {
    hashed_name("site.json", list.as_bytes())
}

/// The files that an earlier `aula build` wrote in a folder with the site lists `lists`, the name and the text of each: the
/// lists, every file that they name, and the parent folders of those files. An error when a site list is not one of this
/// version, or names a file out of the folder.
pub fn earlier_site(lists: Vec<(String, String)>) -> Result<SiteRemoval, Diagnostic> {
    let mut files = BTreeSet::new();
    for (name, text) in lists {
        files.extend(earlier_files(&text)?);
        files.insert(name);
    }
    let above = files.iter().flat_map(|file| Path::new(file).ancestors().skip(1));
    let folders = above.filter(|folder| *folder != Path::new("")).map(Path::to_path_buf).collect();
    Ok(SiteRemoval { files, folders })
}
