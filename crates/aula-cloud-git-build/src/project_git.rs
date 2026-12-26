//! The git of the projects: the reads that the frontend server asks for (`s2s.rs`), the new repository of a project, and
//! the git part of a publish and of a close (`versions.rs`, `drafts.rs`).
//!
//! A push and a build (`making.rs`) use the repositories themselves.

use std::io;

use aula_cloud_s2s_contract::{Commit, CommitId, Entry, EntryType, FileOf, Squashed, Version};
use aula_cloud_store::Failure;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::time_of;
use aula_git_server::{Error, Publish, Published, Refs, Repositories, Repository};
use chrono::{DateTime, Utc};

/// Reads the disk or runs git. The other requests go on.
fn reading<T>(read: impl FnOnce() -> T) -> T {
    tokio::task::block_in_place(read)
}

/// The git of the projects.
#[derive(Clone)]
pub struct ProjectGit(Repositories);

/// What git knows of the head of a draft.
pub(crate) struct DraftHead {
    pub commit: CommitId,
    /// The first line of its message.
    pub subject: String,
    /// The checked email of its person.
    pub person: String,
    /// The time of the commit: git keeps no time of a push.
    pub time: DateTime<Utc>,
    /// When a person closed the draft at this head.
    pub closed: Option<DateTime<Utc>>,
}

impl ProjectGit {
    /// The git of `repositories`.
    pub(crate) const fn new(repositories: Repositories) -> Self {
        Self(repositories)
    }

    /// Reads the repository of a project.
    fn read<T>(
        &self,
        project: &ProjectId,
        read: impl FnOnce(&Repository) -> io::Result<T>,
    ) -> Result<T, Failure> {
        reading(|| {
            let repository = self.0.read(project.repository())?.ok_or_else(|| {
                format!("the project {} has no git repository on the server", project.key())
            })?;
            Ok(read(&repository)?)
        })
    }

    /// The heads of the drafts and of `main`.
    pub(crate) async fn refs(&self, project: &ProjectId) -> Result<Refs, Failure> {
        self.read(project, Repository::refs)
    }

    /// The head of the draft `branch`, or `None` when there is no such draft.
    pub(crate) async fn draft_head(
        &self,
        project: &ProjectId,
        branch: &str,
    ) -> Result<Option<DraftHead>, Failure> {
        self.read(project, |git| {
            let refs = git.refs()?;
            let Some(head) = refs.branch(branch).filter(|_| branch != "main") else {
                return Ok(None);
            };
            let Some(commit) = git.commit(head)? else { return Ok(None) };
            Ok(Some(DraftHead {
                subject: commit.subject_and_body().0,
                person: commit.person(&git.versions(&refs)?).to_owned(),
                time: time_of(commit.author.time),
                closed: refs.closed(branch, head).map(time_of),
                commit: commit.id,
            }))
        })
    }

    /// The first commit of the draft `branch` that no other branch has.
    pub(crate) async fn first_new(
        &self,
        project: &ProjectId,
        branch: &str,
    ) -> Result<Option<Commit>, Failure> {
        self.read(project, |git| git.first_new(branch))
    }

    /// The commits of a branch or of a commit id, newest first: at most `limit`, after `offset` commits.
    pub(crate) async fn log(
        &self,
        project: &ProjectId,
        at: &str,
        offset: usize,
        limit: usize,
    ) -> Result<Vec<Commit>, Failure> {
        self.read(project, |git| git.log(at, offset, limit))
    }

    /// The commit `id`.
    pub(crate) async fn commit(
        &self,
        project: &ProjectId,
        id: &CommitId,
    ) -> Result<Option<Commit>, Failure> {
        self.read(project, |git| git.commit(id))
    }

    /// The versions with their commits, newest first.
    pub(crate) async fn versions(&self, project: &ProjectId) -> Result<Vec<Version>, Failure> {
        self.read(project, |git| git.versions(&git.refs()?))
    }

    /// The commit of `main` of the newest version in the history of `commit`.
    pub(crate) async fn base(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<CommitId>, Failure> {
        self.read(project, |git| {
            let versions = git.versions(&git.refs()?)?;
            Ok(git.base(commit, &versions)?.map(|version| version.commit.clone()))
        })
    }

    /// The commits that a publish of `commit` puts in its version, oldest first.
    pub(crate) async fn squashed(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Vec<Squashed>, Failure> {
        self.read(project, |git| git.squashed(commit, &git.versions(&git.refs()?)?))
    }

    /// The commits that the version with the commit `commit` of `main` squashed, oldest first. Empty when the commit is
    /// no version.
    pub(crate) async fn version_commits(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Vec<Squashed>, Failure> {
        let versions = self.versions(project).await?;
        let version = versions.into_iter().find(|version| version.commit == *commit);
        Ok(version.map(|version| version.squashed).unwrap_or_default())
    }

    /// The branch of a commit: `main` for a version, the draft of the version that squashed the commit, or else the
    /// first branch whose history has it. `None`: no branch has it.
    pub(crate) async fn branch_of(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<String>, Failure> {
        self.read(project, |git| {
            let versions = git.versions(&git.refs()?)?;
            if versions.iter().any(|version| version.commit == *commit) {
                return Ok(Some("main".to_owned()));
            }
            let has = |version: &&Version| version.squashed.iter().any(|one| one.commit == *commit);
            match versions.iter().find(has) {
                Some(version) => Ok(Some(version.draft.clone())),
                None => git.branch_with(commit),
            }
        })
    }

    /// The entries of the folder `id`. The id of a commit gives its root folder.
    pub(crate) async fn tree(
        &self,
        project: &ProjectId,
        id: &str,
    ) -> Result<Option<Vec<Entry>>, Failure> {
        self.read(project, |git| git.tree(id))
    }

    /// The path of each file of the folder `tree`, or of the root folder of a branch or of a commit id `at`.
    pub(crate) async fn paths(
        &self,
        project: &ProjectId,
        tree: Option<&str>,
        at: &str,
    ) -> Result<Option<Vec<String>>, Failure> {
        self.read(project, |git| {
            let tree = match tree {
                Some(tree) => Some(tree.to_owned()),
                None => git.folder(at, "")?,
            };
            let mut paths = Vec::new();
            let there = tree.map_or(Ok(false), |tree| add_paths(git, &tree, "", &mut paths))?;
            Ok(there.then_some(paths))
        })
    }

    /// The bytes of a file.
    pub(crate) async fn file(
        &self,
        project: &ProjectId,
        file: &FileOf,
    ) -> Result<Option<Vec<u8>>, Failure> {
        self.read(project, |git| match file {
            FileOf::Object(id) => git.blob(id),
            FileOf::Path { at, path } => git.file(at, path),
        })
    }

    /// Makes the repository of a project, with no commit.
    pub(crate) async fn create(&self, project: &ProjectId) -> Result<(), Failure> {
        Ok(reading(|| self.0.create(project.repository()))?)
    }

    /// Publishes the head of a draft: the new commit of `main`, or why git refuses it.
    pub async fn publish(
        &self,
        project: &ProjectId,
        publish: &Publish<'_>,
    ) -> Result<Result<Published, String>, Failure> {
        refused(reading(|| self.0.publish(project.repository(), publish)))
    }

    /// Closes a draft at its head `commit`, or says why git refuses it. A draft that is closed already keeps its time.
    pub(crate) async fn close(
        &self,
        project: &ProjectId,
        branch: &str,
        commit: &CommitId,
    ) -> Result<Result<(), String>, Failure> {
        refused(reading(|| self.0.close(project.repository(), branch, commit).map(|_| ())))
    }
}

/// Splits why git refuses a change from an error.
fn refused<T>(done: Result<T, Error>) -> Result<Result<T, String>, Failure> {
    match done {
        Ok(done) => Ok(Ok(done)),
        Err(Error::Refused(why)) => Ok(Err(why)),
        Err(Error::Failed(error)) => Err(error.into()),
    }
}

/// Adds the path of each file in the folder `tree`: the folders first, then the files, by name. `false` when there is
/// no such folder.
fn add_paths(
    git: &Repository,
    tree: &str,
    folder: &str,
    paths: &mut Vec<String>,
) -> io::Result<bool> {
    let Some(mut entries) = git.tree(tree)? else { return Ok(false) };
    entries.sort_by_cached_key(|entry| (entry.kind != EntryType::Tree, entry.name.to_lowercase()));
    for Entry { name, id, kind, .. } in entries {
        match kind {
            EntryType::Tree => {
                add_paths(git, &id, &format!("{folder}{name}/"), paths)?;
            }
            EntryType::Gitlink => {}
            _ => paths.push(format!("{folder}{name}")),
        }
    }
    Ok(true)
}
