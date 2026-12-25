//! The calls with a JSON answer, and the one that gives a file.

use aula_cloud_contract::Platform;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::contract::Contract;
use crate::{Commit, CommitId, Entry, RepositoryId, Squashed};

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
    Log: "/log" => Vec<Commit>,
    OneCommit: "/commit" => Option<Commit>,
    Base: "/base" => Option<CommitId>,
    SquashedBy: "/squashed" => Vec<Squashed>,
    VersionCommits: "/version-commits" => Vec<Squashed>,
    BranchOf: "/branch-of" => Option<String>,
    Tree: "/tree" => Option<Vec<Entry>>,
    Paths: "/paths" => Option<Vec<String>>,
    Publish: "/publish" => Result<(), String>,
    CloseDraft: "/close-draft" => Result<(), String>,
    BuildHead: "/build-head" => Result<bool, NoBuild>,
}

/// Makes the repository of a new project, with no commit. A repository that is there does not change.
#[derive(Serialize, Deserialize, TS)]
pub struct MakeRepository {
    /// The repository.
    pub repository: RepositoryId,
}

/// The commits of a branch or of a commit id, newest first.
#[derive(Serialize, Deserialize, TS)]
pub struct Log {
    /// The repository.
    pub repository: RepositoryId,
    /// A branch or a commit id.
    pub at: String,
    /// How many commits come before the first one of the answer.
    pub offset: usize,
    /// The most commits. `None`: each one.
    pub limit: Option<usize>,
}

/// The commit `commit`.
#[derive(Serialize, Deserialize, TS)]
pub struct OneCommit {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit.
    pub commit: CommitId,
}

/// The commit of `main` of the newest version in the history of `commit`.
#[derive(Serialize, Deserialize, TS)]
pub struct Base {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit.
    pub commit: CommitId,
}

/// The commits that a publish of `commit` puts in its version, oldest first.
#[derive(Serialize, Deserialize, TS)]
pub struct SquashedBy {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit.
    pub commit: CommitId,
}

/// The commits that the version with the commit `commit` of `main` squashed, oldest first. Empty when the commit is no
/// version.
#[derive(Serialize, Deserialize, TS)]
pub struct VersionCommits {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit of `main`.
    pub commit: CommitId,
}

/// The branch of `commit`: `main` for a version, the draft of the version that squashed it, or else the first branch
/// whose history has it.
#[derive(Serialize, Deserialize, TS)]
pub struct BranchOf {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit.
    pub commit: CommitId,
}

/// The entries of the folder `id`. The id of a commit gives its root folder.
#[derive(Serialize, Deserialize, TS)]
pub struct Tree {
    /// The repository.
    pub repository: RepositoryId,
    /// The id of a folder or of a commit.
    pub id: String,
}

/// The path of each file of a folder.
#[derive(Serialize, Deserialize, TS)]
pub struct Paths {
    /// The repository.
    pub repository: RepositoryId,
    /// The id of the folder. `None`: the root folder of `at`.
    pub tree: Option<String>,
    /// A branch or a commit id.
    pub at: String,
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
    /// The commit of the version that the person saw as the published one. `None`: there was none.
    pub base: Option<CommitId>,
    /// The email of the person: git keeps it.
    pub email: String,
}

/// Closes a draft at its head `commit`. Nothing changes when the draft is closed already. The answer says why not.
#[derive(Serialize, Deserialize, TS)]
pub struct CloseDraft {
    /// The repository.
    pub repository: RepositoryId,
    /// The branch of the draft.
    pub draft: String,
    /// The head that the person saw.
    pub commit: CommitId,
    /// The id of the person.
    pub person: String,
}

/// Starts the first build of a commit that has none. Only the head of a branch gets one. The answer says whether this
/// call did it: another one can do it at the same time.
#[derive(Serialize, Deserialize, TS)]
pub struct BuildHead {
    /// The repository.
    pub repository: RepositoryId,
    /// The commit, a text from outside.
    pub commit: String,
    /// The id of the person who retries: the build counts for the hour of the person.
    pub person: String,
    /// Who did it: the person, or their agent.
    pub platform: Platform,
}

/// Why a commit gets no new build.
#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum NoBuild {
    /// The caller read an old list of the builds.
    Old(String),
    /// The commit is of `main`, and a version waits for its rows: for the build of its draft, or for its publisher.
    Draft(String),
}

impl NoBuild {
    /// The text for the agent.
    pub fn why(self) -> String {
        let (Self::Old(why) | Self::Draft(why)) = self;
        why
    }
}

/// The path of the call `ReadFile`.
pub const READ_FILE: &str = "/file";

/// The bytes of a file: the raw body of the answer, or 404 when there is no such file.
#[derive(Serialize, Deserialize, TS)]
pub struct ReadFile {
    /// The repository.
    pub repository: RepositoryId,
    /// Which file.
    pub file: FileOf,
}

/// The name of a file in a repository.
#[derive(Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum FileOf {
    /// The id of its object.
    Object(String),
    /// Its path in a branch or in a commit id.
    Path {
        /// A branch or a commit id.
        at: String,
        /// The path.
        path: String,
    },
}
