//! The commits, and the versions that they publish.

use std::fmt::Display;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::CommitId;

/// A published version: a commit of `main`, from its message (`docs/contracts/git.md`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Version {
    /// 1 is the first.
    pub number: usize,
    /// The commit of `main`.
    pub commit: CommitId,
    /// The time of that commit, in Unix seconds.
    pub time: i64,
    /// The title.
    pub title: String,
    /// The draft that it published.
    pub draft: String,
    /// The head of that draft.
    pub source: CommitId,
    /// The commit of `main` before it.
    pub base: Option<CommitId>,
    /// The person who published it.
    pub published_by: String,
    /// The version of aula that built it.
    pub aula: String,
    /// The commits of the draft that it has, oldest first.
    pub squashed: Vec<Squashed>,
}

/// A commit of a draft: its id and the first line of its message.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Squashed {
    pub commit: CommitId,
    pub subject: String,
}

/// A person of a commit.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Signature {
    /// The name.
    pub name: String,
    /// The email.
    pub email: String,
    /// The time, in Unix seconds.
    pub time: i64,
}

/// A commit.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Commit {
    /// Its id.
    pub id: CommitId,
    /// The id of its tree.
    pub tree: String,
    /// Its message, without one line end at the end.
    pub message: String,
    /// Who wrote the change.
    pub author: Signature,
    /// Who made the commit.
    pub committer: Signature,
    /// Its parents.
    pub parents: Vec<CommitId>,
}

impl Commit {
    /// The email of the person who made it part of the project: who published it when it is one of `versions`, else who
    /// pushed it. Each is checked. `versions` are all those of the repository. The author of a commit is a text that
    /// nobody checks: do not show it.
    pub fn person<'a>(&'a self, versions: &'a [Version]) -> &'a str {
        let version = versions.iter().find(|version| version.commit == self.id);
        version.map_or(&self.committer.email, |version| &version.published_by)
    }

    /// The first line of its message, and the other lines.
    pub fn subject_and_body(&self) -> (String, String) {
        let (subject, body) = self.message.split_once('\n').unwrap_or((&self.message, ""));
        let subject = Some(subject.trim()).filter(|subject| !subject.is_empty());
        (subject.unwrap_or("(no message)").to_owned(), body.trim().to_owned())
    }
}

/// Why nobody can publish a draft whose history does not have the newest version of the project, `version`. The page of the
/// draft and the refusal of a publish say it.
#[must_use]
pub fn not_in_draft(version: impl Display) -> String {
    format!(
        "version {version} is not in this draft: ask your agent to update the draft, then review its changes again"
    )
}
