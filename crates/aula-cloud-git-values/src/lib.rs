//! The values of git in aula-cloud: what a repository has, as plain data.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `commit_id`, `repository_id` | The ids. They come from outside, and a value of these types is valid |
//! | `history` | A commit, a published version, and the commits that a version squashed |
//! | `files` | An entry of a folder, and the changed files between two commits |
//!
//! It is a separate crate because each part of aula-cloud uses these values: the git server reads them from a
//! repository, the store keeps the ids in its rows, the two servers send them to each other, and the web pages show
//! them. It does not run git and it reads no repository: `aula-git-server` does.
//!
//! The values are JSON between the two servers and in the pages, so each type is also a TypeScript type.

#![expect(missing_docs, reason = "the comment of a type says what its fields are")]

mod commit_id;
mod files;
mod history;
mod repository_id;

pub use commit_id::CommitId;
pub use files::{ChangedFile, CodeChanges, CodeEntryKind, Entry, FileDiff, FileStatus, text_of};
pub use history::{Commit, Signature, Squashed, Version, not_in_draft};
pub use repository_id::{RepositoryId, is_name};
