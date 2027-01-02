//! The files of a commit, and their changes between two commits.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// An entry of a folder.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FolderEntry {
    /// Its name.
    pub name: String,
    /// The id of its object.
    pub id: String,
    /// What it is.
    pub kind: CodeEntryKind,
}

/// The text of a file, or `None` when it is binary. A text file is UTF-8 with no NUL.
pub fn text_of(bytes: &[u8]) -> Option<&str> {
    str::from_utf8(bytes).ok().filter(|text| !text.contains('\0'))
}

/// What an entry of a folder is: a folder, a file, a program, a symbolic link, or a commit of another repository.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum CodeEntryKind {
    Tree,
    Blob,
    Exec,
    Symlink,
    Gitlink,
}

/// A changed file between two commits. The git + build server makes the list of them, and a page shows it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChangedFile {
    pub path: String,
    /// The path before a rename.
    pub old_path: Option<String>,
    pub status: FileStatus,
    /// The mode of git before the change. `null`: the file is new.
    pub old_mode: Option<String>,
    /// The mode of git after the change. `null`: the file is deleted.
    pub new_mode: Option<String>,
    pub diff: FileDiff,
}

/// What happened to a file. A renamed file has the same bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum FileStatus {
    Added,
    Modified,
    Deleted,
    Renamed,
}

/// How many lines of a file changed.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FileDiff {
    Text {
        additions: usize,
        deletions: usize,
        /// The id of the object before the change. `null`: the file is new.
        old: Option<String>,
        /// The id of the object after the change. `null`: the file is deleted.
        new: Option<String>,
    },
    Binary,
}

/// The changed lines of one text file. A page asks for them when the file is open and near the screen.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct FileLines {
    /// The hunks of the unified diff, with no header.
    pub patch: String,
    /// The whole text before the change. Empty for a new file.
    pub old: String,
    /// The whole text after the change. Empty for a deleted file.
    pub new: String,
}
