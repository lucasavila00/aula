//! The output folder of `aula build`: the files that an earlier site wrote there and the folders
//! to remove when they are empty, the check of the two folders, and the summary line.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use aula_diagnostic::{Diagnostic, plural};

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

/// The error when the output folder and the project folder hold each other. Both are absolute, with no `..`.
pub fn site_out(project: &str, out: &str) -> Result<(), Diagnostic> {
    let (project, out) = (Path::new(project), Path::new(out));
    if project.starts_with(out) || out.starts_with(project) {
        return Err(Diagnostic::error("the output folder and the project folder hold each other")
            .code("wrong-argument")
            .hint("give an output folder that is outside the project folder"));
    }
    Ok(())
}

/// The summary line of `aula build`: `<out>: N videos, N files, N kB`, the kB rounded up. A folder in the project
/// `root` has its path from there.
pub fn site_line(root: &str, out: &str, videos: usize, files: usize, bytes: u64) -> String {
    let inside = Path::new(out).strip_prefix(root).ok().and_then(Path::to_str);
    let out = inside.filter(|path| !path.is_empty()).unwrap_or(out);
    let (videos, files) = (plural(videos, "video", "videos"), plural(files, "file", "files"));
    format!("{out}: {videos}, {files}, {} kB", bytes.div_ceil(1024))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_output_folder_and_the_project_folder_do_not_hold_each_other() {
        assert!(site_out("/root", "/root").is_err());
        assert!(site_out("/root", "/root/sub").is_err());
        assert!(site_out("/root/sub", "/root").is_err());
        assert!(site_out("/root", "/other").is_ok());
        assert!(site_out("/root", "/rootx").is_ok());
    }

    #[test]
    fn the_summary_line_rounds_bytes_up_and_names_the_folder() {
        assert_eq!(site_line("/root", "/root/dist", 2, 3, 0), "dist: 2 videos, 3 files, 0 kB");
        assert_eq!(site_line("/root", "/out", 1, 1, 1024), "/out: 1 video, 1 file, 1 kB");
        assert_eq!(site_line("/root", "/out", 2, 3, 1025), "/out: 2 videos, 3 files, 2 kB");
    }
}
