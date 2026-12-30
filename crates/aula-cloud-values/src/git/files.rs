//! The files of a commit, and their changes between two commits.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// An entry of a folder.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Entry {
    /// Its name.
    pub name: String,
    /// The id of its object.
    pub id: String,
    /// What it is.
    pub kind: CodeEntryKind,
}

/// The text of a file, or `None` when it is binary: as git does, a zero byte in the first 8000 bytes says so, and also
/// too many control characters.
pub fn text_of(bytes: &[u8]) -> Option<String> {
    let start = &bytes[..bytes.len().min(8000)];
    let controls = start.iter().filter(|byte| matches!(byte, 1..=6 | 15..=31)).count();
    let binary = start.contains(&0) || controls * 10 > start.len() * 3;
    (!binary).then(|| String::from_utf8_lossy(bytes).into_owned())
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

impl CodeEntryKind {
    /// Its mode, as git writes it.
    pub fn mode(self) -> &'static str {
        match self {
            Self::Tree => "40000",
            Self::Blob => "100644",
            Self::Exec => "100755",
            Self::Symlink => "120000",
            Self::Gitlink => "160000",
        }
    }
}

/// The changes of the files between two commits. The git + build server makes them, and a page shows them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CodeChanges {
    /// The changed files, in the order of their paths: the first ones when there are too many.
    pub files: Vec<ChangedFile>,
    /// How many other files changed.
    pub omitted: usize,
}

/// A changed file.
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

/// The changed lines of a file.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FileDiff {
    Text {
        additions: usize,
        deletions: usize,
        /// The hunks of the unified diff, with no header.
        patch: String,
        /// The whole text before the change. Empty for a new file.
        old: String,
        /// The whole text after the change. Empty for a deleted file.
        new: String,
    },
    Binary,
    /// The file, or all the files before it, have too many bytes.
    TooLarge,
}
