//! The values of git in aula-cloud: what a repository has, as plain data.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `commit_id`, `repository_id` | The ids. They come from outside, and a value of these types is valid |
//! | `history` | A commit, and its short form: the id and the first line |
//! | `files` | An entry of a folder, and the changed files between two commits |
//! | `exchange` | What a git client asks for over HTTP. The two servers read it from the path |
//!
//! Each part of aula-cloud uses these values: the git server reads them from a repository, the store keeps the ids in its
//! rows, the two servers send them to each other, and the web pages show them. This module reads no repository.
//!
//! The types have a TypeScript declaration for two reasons: some are in the data of a page, and `s2s::contract` makes its hash
//! from the declarations of the calls.

mod commit_id;
mod exchange;
mod files;
mod history;
mod repository_id;

pub use commit_id::CommitId;
pub use exchange::{Exchange, Service, Step};
pub use files::{
    ChangedFile, CodeChanges, CodeEntryKind, FileDiff, FileStatus, FolderEntry, text_of,
};
pub use history::{Commit, Signature, Squashed};
pub use repository_id::{RepositoryId, is_name};
