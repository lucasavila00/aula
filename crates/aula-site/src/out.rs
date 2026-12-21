//! The output folder of `aula build`: the files that an earlier site wrote there and the folders
//! to remove when they are empty, the check of the two folders, and the summary line.

use aula_diagnostic::Diagnostic;

use crate::code::hashed_name;
use crate::files::earlier_files;

/// The files to remove from a folder before a site is written, and their parent folders, deepest
/// first: a folder is removed only when it is empty.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteRemoval {
    /// The path of each file to remove, from the folder.
    pub files: Vec<String>,
    /// The parent folders of the files, deepest first, each one time.
    pub folders: Vec<String>,
}

/// The kind of a path, as the engine's `files` import gives it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PathKind {
    /// A regular file.
    File,
    /// A folder.
    Folder,
    /// A symbolic link.
    Link,
    /// Nothing there.
    Nothing,
}

/// What `earlier-files` reads through the engine's `files` import.
pub trait Folder {
    /// The names of the entries of `folder`, or none when there is no such folder.
    fn list(&self, folder: &str) -> Result<Option<Vec<String>>, String>;
    /// The bytes of `path`, or none when there is no such file.
    fn read(&self, path: &str) -> Result<Option<Vec<u8>>, String>;
    /// The kind of `path`.
    fn kind(&self, path: &str) -> Result<PathKind, String>;
}

/// True when `name` is the name of a site list: `site-<hash>.json`, its hash in lowercase hex.
fn is_list_name(name: &str) -> bool {
    let Some(id) = name.strip_prefix("site-").and_then(|rest| rest.strip_suffix(".json")) else {
        return false;
    };
    !id.is_empty() && id.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

/// The name of the site list with the text `list`: `site-<hash>.json`.
pub fn list_name(list: &str) -> String {
    hashed_name("site.json", list.as_bytes())
}

/// `path` with `/` after `folder`: the path from `folder` to `name`.
fn joined(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.to_owned()
    } else if folder.ends_with('/') {
        format!("{folder}{name}")
    } else {
        format!("{folder}/{name}")
    }
}

/// The parent of a path with `/`: `.` for a name at the root, `""` at the top.
fn parent_of(path: &str) -> &str {
    match path.rfind('/') {
        Some(0) => "",
        Some(at) => &path[..at],
        None => ".",
    }
}

/// The depth of a path with `/`: the number of its folders.
fn depth(path: &str) -> usize {
    path.split('/').count()
}

/// The files that an earlier `aula build` wrote in `out`, read through `folder` (the engine's
/// `files` import): its site lists, every file that they name, and the parent folders of those
/// files, deepest first. An error when a site list is not one of this version, names a file out
/// of the folder, or cannot be read.
pub fn earlier_files_in<F: Folder>(folder: &F, out: &str) -> Result<SiteRemoval, Diagnostic> {
    let mut names = folder.list(out).map_err(Diagnostic::error)?.unwrap_or_default();
    names.sort();
    let mut files: Vec<String> = Vec::new();
    for name in names {
        if !is_list_name(&name) {
            continue;
        }
        let path = joined(out, &name);
        match folder.kind(&path).map_err(Diagnostic::error)? {
            PathKind::File => {}
            _ => continue,
        }
        let bytes = folder
            .read(&path)
            .map_err(Diagnostic::error)?
            .ok_or_else(|| Diagnostic::error(format!("the site list {path} is not there")))?;
        let text = String::from_utf8_lossy(&bytes);
        for file in earlier_files(&text)?.into_iter().chain([name]) {
            if !files.contains(&file) {
                files.push(file);
            }
        }
    }
    let mut folders: Vec<String> = Vec::new();
    for file in &files {
        let mut parent = parent_of(file);
        while parent != "." && !parent.is_empty() {
            if !folders.iter().any(|known| known == parent) {
                folders.push(parent.to_owned());
            }
            parent = parent_of(parent);
        }
    }
    folders.sort_by_key(|folder| std::cmp::Reverse(depth(folder)));
    Ok(SiteRemoval { files, folders })
}

/// `inner` from `outer` (`.` for the folder itself), or none when `inner` is not in `outer`:
/// a file named `..x` is in it.
pub fn within(outer: &str, inner: &str) -> Option<String> {
    fn parts(path: &str) -> (bool, Vec<&str>) {
        let absolute = path.starts_with('/');
        let mut parts: Vec<&str> = Vec::new();
        for part in path.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    if parts.last().is_some_and(|last| *last != "..") {
                        parts.pop();
                    } else if !absolute {
                        parts.push("..");
                    }
                }
                name => parts.push(name),
            }
        }
        (absolute, parts)
    }
    let (outer_absolute, outer_parts) = parts(outer);
    let (inner_absolute, inner_parts) = parts(inner);
    if outer_absolute != inner_absolute || inner_parts.len() < outer_parts.len() {
        return None;
    }
    if !outer_parts.iter().zip(&inner_parts).all(|(one, other)| one == other) {
        return None;
    }
    if inner_parts.len() == outer_parts.len() {
        return Some(".".to_owned());
    }
    Some(inner_parts[outer_parts.len()..].join("/"))
}

/// True when `inner` is `outer` or a file or folder inside it.
pub fn inside(outer: &str, inner: &str) -> bool {
    within(outer, inner).is_some()
}

/// The error when the output folder and the repository folder hold each other.
pub fn site_out(repository: &str, out: &str) -> Result<(), Diagnostic> {
    if inside(repository, out) || inside(out, repository) {
        return Err(Diagnostic::error(
            "the output folder and the repository folder hold each other",
        )
        .code("wrong-argument")
        .hint("give an output folder that is outside the repository folder"));
    }
    Ok(())
}

/// The summary line of `aula build`: `<out>: N videos, N files, N kB`, the kB rounded up.
pub fn site_line(out: &str, videos: u32, copied: u32, bytes: u64) -> String {
    format!("{out}: {videos} videos, {copied} files, {} kB", bytes.div_ceil(1024))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_holds_itself_and_its_files_and_not_a_similar_sibling() {
        assert!(inside("/root", "/root"));
        assert!(inside("/root", "/root/..x"));
        assert!(inside("/root", "/root/sub/file.png"));
        assert!(!inside("/root", "/root/../secret"));
        assert!(!inside("/root/sub", "/root"));
        assert!(!inside("/root", "/other"));
        assert!(!inside("/root", "/rootx/file"));
        assert_eq!(within("/root", "/root"), Some(".".to_owned()));
        assert_eq!(within("/root", "/root/sub/file.png"), Some("sub/file.png".to_owned()));
        assert_eq!(within("/root", "/root/..x"), Some("..x".to_owned()));
        assert_eq!(within("/root", "/root/../secret"), None);
        assert_eq!(within("/root/sub", "/root"), None);
    }

    #[test]
    fn the_summary_line_rounds_bytes_up_and_names_the_folder() {
        assert_eq!(site_line("/out", 2, 3, 0), "/out: 2 videos, 3 files, 0 kB");
        assert_eq!(site_line("/out", 2, 3, 1024), "/out: 2 videos, 3 files, 1 kB");
        assert_eq!(site_line("/out", 2, 3, 1025), "/out: 2 videos, 3 files, 2 kB");
    }
}
