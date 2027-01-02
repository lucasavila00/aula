//! The calls with a JSON answer, and the one that gives a file.

use crate::git::{ChangedFile, Commit, CommitId, FileLines, FolderEntry, RepositoryId};
use crate::{CopyHost, CopyRefusal};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::publish::DraftRefusal;
use crate::s2s::contract::Contract;

/// A call: a `POST` with the JSON of this type. The answer is the JSON of `Answer`.
pub trait Call: Serialize + DeserializeOwned + Send + 'static {
    /// The path of the call.
    const PATH: &'static str;
    /// What the answer has.
    type Answer: Serialize + DeserializeOwned + Send + 'static;
}

/// Declares the calls: the path, and the type of the answer of each one.
macro_rules! calls {
    ($($name:ident: $path:literal => $answer:ty,)+) => {
        $(impl Call for $name {
            const PATH: &'static str = $path;
            type Answer = $answer;
        })+

        /// Adds each call to `contract`.
        pub fn add_calls(contract: &mut Contract) {
            $(contract.json_call::<$name, $answer>($path);)+
        }
    };
}

calls! {
    MakeRepository: "/make-repository" => (),
    CommitsOf: "/log" => Vec<Commit>,
    OneCommit: "/commit" => Option<Commit>,
    BaseOf: "/base" => Option<CommitId>,
    SquashedBy: "/squashed" => NewestCommits,
    VersionCommits: "/version-commits" => NewestCommits,
    Tree: "/tree" => Option<Vec<FolderEntry>>,
    Paths: "/paths" => Option<Vec<String>>,
    ChangesOf: "/changes" => Vec<ChangedFile>,
    LinesOf: "/lines" => Option<FileLines>,
    Publish: "/publish" => Result<(), DraftRefusal>,
    CloseDraftCall: "/close-draft" => Result<(), DraftRefusal>,
    MakeCopyCall: "/make-copy" => Result<(), CopyRefusal>,
    RemoveCopyCall: "/remove-copy" => (),
}

/// Makes the repository of a new project, with no commit. A repository that is there does not change.
#[derive(Serialize, Deserialize, TS)]
pub struct MakeRepository {
    /// The repository.
    pub repository: RepositoryId,
}

/// The commits of a branch or of a commit id, newest first.
#[derive(Serialize, Deserialize, TS)]
pub struct CommitsOf {
    /// The repository.
    pub repository: RepositoryId,
    /// A branch or a commit id.
    pub at: String,
}

/// The commit `commit`, when the history of the branch `branch` has it.
#[derive(Serialize, Deserialize, TS)]
pub struct OneCommit {
    /// The repository.
    pub repository: RepositoryId,
    /// The name of the branch: a draft, or `main`.
    pub branch: String,
    /// The commit.
    pub commit: CommitId,
}

/// The commit of `main` of the newest version in the history of `commit`.
#[derive(Serialize, Deserialize, TS)]
pub struct BaseOf {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit.
    pub commit: CommitId,
}

/// The commits that a publish of `commit` puts in its version.
#[derive(Serialize, Deserialize, TS)]
pub struct SquashedBy {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit.
    pub commit: CommitId,
    /// The most commits of the answer.
    pub most: usize,
}

/// The commits that the version with the commit `commit` of `main` squashed. None when the commit is no version.
#[derive(Serialize, Deserialize, TS)]
pub struct VersionCommits {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit of `main`.
    pub commit: CommitId,
    /// The most commits of the answer.
    pub most: usize,
}

/// The commits of a version, or of the next one.
#[derive(Default, Serialize, Deserialize, TS)]
pub struct NewestCommits {
    /// The newest ones, newest first.
    pub commits: Vec<Commit>,
    /// The number of all of them.
    pub count: usize,
}

/// The entries of the folder `id`. The id of a commit gives its root folder.
#[derive(Serialize, Deserialize, TS)]
pub struct Tree {
    /// The repository.
    pub repository: RepositoryId,
    /// The id of a folder or of a commit.
    pub id: String,
}

/// The path of each file of a commit.
#[derive(Serialize, Deserialize, TS)]
pub struct Paths {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit.
    pub commit: CommitId,
}

/// The changed files between two commits.
#[derive(Serialize, Deserialize, TS)]
pub struct ChangesOf {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit before. `None`: each file is new.
    pub base: Option<CommitId>,
    /// The commit after.
    pub head: CommitId,
}

/// The changed lines between two files. `None` when one of them is no text file of the repository.
#[derive(Serialize, Deserialize, TS)]
pub struct LinesOf {
    /// The repository.
    pub repository: RepositoryId,
    /// The id of the object of the file before. `None`: the file is new.
    pub old: Option<String>,
    /// The id of the object of the file after. `None`: the file is deleted.
    pub new: Option<String>,
}

/// Publishes a draft at its head, with the name of the draft: a new version with its rows. The answer says why not.
#[derive(Serialize, Deserialize, TS)]
pub struct Publish {
    /// The repository.
    pub repository: RepositoryId,
    /// The branch of the draft.
    pub draft: String,
    /// The head that the person saw.
    pub commit: CommitId,
    /// The email of the person: git keeps it.
    pub email: String,
}

/// Closes a draft at its head `commit`. Nothing changes when the draft is closed already. The answer says why not.
#[derive(Serialize, Deserialize, TS)]
pub struct CloseDraftCall {
    /// The repository.
    pub repository: RepositoryId,
    /// The branch of the draft.
    pub draft: String,
    /// The head that the person saw.
    pub commit: CommitId,
    /// The id of the person.
    pub person: String,
}

/// Makes the key of a new copy of the repository on a host, with the row of the copy. The answer says why not.
#[derive(Serialize, Deserialize, TS)]
pub struct MakeCopyCall {
    /// The repository.
    pub repository: RepositoryId,
    /// Where the copy is.
    pub host: CopyHost,
    /// The name of the repository there, as the person wrote it.
    pub to: String,
    /// The id of the person.
    pub person: String,
}

/// Removes the row of a copy, then its key. Nothing changes when there is no such copy.
#[derive(Serialize, Deserialize, TS)]
pub struct RemoveCopyCall {
    /// The repository.
    pub repository: RepositoryId,
    /// Where the copy is.
    pub host: CopyHost,
    /// The id of the person.
    pub person: String,
}

/// The path of the call `ReadFile`.
pub const READ_FILE: &str = "/file";

/// The bytes of a file: the raw body of the answer, or 404 when there is no such file.
#[derive(Serialize, Deserialize, TS)]
pub struct ReadFile {
    /// The repository.
    pub repository: RepositoryId,
    /// The id of its object.
    pub id: String,
}
