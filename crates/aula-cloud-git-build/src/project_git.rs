//! The git of the projects: the reads that the frontend server asks for (`s2s.rs`), the new repository of a project, and
//! the git part of a publish and of a close (`versions.rs`, `drafts.rs`).
//!
//! A push and a build (`making.rs`) use the repositories themselves.

use std::io;

use aula_cloud_git::{
    CopyPush, CopyUrls, Merged, NewVersion, Refs, Repositories, Repository, RepositoryError,
    Version,
};
use aula_cloud_rules::CopyHost;
use aula_cloud_rules::git::{CodeEntryKind, CommitId, FolderEntry, Squashed};
use aula_cloud_rules::publish::DraftRefusal;
use aula_cloud_rules::s2s::NewestCommits;
use aula_cloud_store::Failure;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::time_of;
use chrono::{DateTime, Utc};

/// Reads the disk or runs git. The other requests go on.
fn reading<T>(read: impl FnOnce() -> T) -> T {
    tokio::task::block_in_place(read)
}

/// The git of the projects.
#[derive(Clone)]
pub(crate) struct ProjectGit(Repositories);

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
    pub(crate) fn read<T>(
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
            let Some(head) = refs.draft(branch) else {
                return Ok(None);
            };
            let Some(commit) = git.commit(head)? else { return Ok(None) };
            let versions = git.versions()?;
            let versions = versions.iter().map(|one| (&one.commit, &*one.published_by));
            Ok(Some(DraftHead {
                subject: commit.subject_and_body().0,
                person: commit.person(versions).to_owned(),
                time: time_of(commit.author.time),
                closed: refs.closed(branch, head).map(time_of),
                commit: commit.id,
            }))
        })
    }

    /// The versions with their commits, newest first.
    pub(crate) async fn versions(&self, project: &ProjectId) -> Result<Vec<Version>, Failure> {
        self.read(project, Repository::versions)
    }

    /// The commit of `main` of the newest version in the history of `commit`.
    pub(crate) async fn base(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<CommitId>, Failure> {
        self.read(project, |git| Ok(git.base(commit)?.map(|version| version.commit)))
    }

    /// The answer to [`aula_cloud_rules::s2s::SquashedBy`].
    pub(crate) async fn squashed(
        &self,
        project: &ProjectId,
        commit: &CommitId,
        most: usize,
    ) -> Result<NewestCommits, Failure> {
        self.read(project, |git| newest(git, &git.squashed(commit)?, most))
    }

    /// The answer to [`aula_cloud_rules::s2s::VersionCommits`].
    pub(crate) async fn version_commits(
        &self,
        project: &ProjectId,
        commit: &CommitId,
        most: usize,
    ) -> Result<NewestCommits, Failure> {
        self.read(project, |git| {
            let versions = git.versions()?;
            let version = versions.iter().find(|version| version.commit == *commit);
            newest(git, version.map_or(&[], |version| &version.squashed), most)
        })
    }

    /// The path of each file of a commit.
    pub(crate) async fn paths(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<Vec<String>>, Failure> {
        self.read(project, |git| {
            let mut paths = Vec::new();
            let there = add_paths(git, commit.as_str(), "", &mut paths)?;
            Ok(there.then_some(paths))
        })
    }

    /// Makes the repository of a project, with no commit.
    pub(crate) async fn create(&self, project: &ProjectId) -> Result<(), Failure> {
        Ok(reading(|| self.0.create(project.repository()))?)
    }

    /// Publishes the head of a draft, or says why git refuses it.
    pub(crate) async fn publish(
        &self,
        project: &ProjectId,
        publish: &NewVersion<'_>,
    ) -> Result<Result<(), DraftRefusal>, Failure> {
        refused(reading(|| self.0.publish(project.repository(), publish)))
    }

    /// The merge of the version `newest` into the head `head` of a draft. `None`: git cannot merge the two.
    pub(crate) async fn merged(
        &self,
        project: &ProjectId,
        head: &CommitId,
        newest: &Version,
    ) -> Result<Option<Merged>, Failure> {
        Ok(reading(|| self.0.merged(project.repository(), head, newest))?)
    }

    /// Adds the version `newest` to the draft `branch` at its head `head`, with the files of `tree`. `false`: a push or a
    /// publish came first.
    pub(crate) async fn add_version(
        &self,
        project: &ProjectId,
        branch: &str,
        head: &CommitId,
        newest: &Version,
        tree: &str,
    ) -> Result<bool, Failure> {
        let repository = project.repository();
        Ok(reading(|| self.0.add_version(repository, branch, head, newest, tree))?)
    }

    /// Makes the key of the copy on `host`: the public key.
    pub(crate) fn make_copy_key(
        &self,
        project: &ProjectId,
        host: CopyHost,
    ) -> Result<String, Failure> {
        Ok(reading(|| self.0.make_copy_key(project.repository(), host))?)
    }

    /// Removes the key of the copy on `host`.
    pub(crate) fn remove_copy_key(
        &self,
        project: &ProjectId,
        host: CopyHost,
    ) -> Result<(), Failure> {
        Ok(reading(|| self.0.remove_copy_key(project.repository(), host))?)
    }

    /// The push of all the refs to the repository `to` of `host`, or `None` when the project has no repository here.
    pub(crate) fn copy_push(
        &self,
        project: &ProjectId,
        host: CopyHost,
        urls: &CopyUrls,
        to: &str,
    ) -> Result<Option<CopyPush>, Failure> {
        Ok(reading(|| self.0.copy_push(project.repository(), host, urls, to))?)
    }

    /// Closes a draft at its head `commit`, or says why git refuses it. A draft that is closed already keeps its time.
    pub(crate) async fn close(
        &self,
        project: &ProjectId,
        branch: &str,
        commit: &CommitId,
    ) -> Result<Result<(), DraftRefusal>, Failure> {
        refused(reading(|| self.0.close(project.repository(), branch, commit)))
    }
}

/// The newest `most` commits of `squashed`, which has the oldest first. A commit that is not in the repository is only in the
/// number.
fn newest(git: &Repository, squashed: &[Squashed], most: usize) -> io::Result<NewestCommits> {
    let mut commits = Vec::new();
    for Squashed { commit, .. } in squashed.iter().rev().take(most) {
        commits.extend(git.commit(commit)?);
    }
    Ok(NewestCommits { commits, count: squashed.len() })
}

/// Splits why git refuses a change from an error.
fn refused<T>(done: Result<T, RepositoryError>) -> Result<Result<T, DraftRefusal>, Failure> {
    match done {
        Ok(done) => Ok(Ok(done)),
        Err(RepositoryError::Refused(why)) => Ok(Err(why)),
        Err(RepositoryError::Failed(error)) => Err(error.into()),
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
    entries
        .sort_by_cached_key(|entry| (entry.kind != CodeEntryKind::Tree, entry.name.to_lowercase()));
    for FolderEntry { name, id, kind, .. } in entries {
        match kind {
            CodeEntryKind::Tree => {
                add_paths(git, &id, &format!("{folder}{name}/"), paths)?;
            }
            CodeEntryKind::Gitlink => {}
            _ => paths.push(format!("{folder}{name}")),
        }
    }
    Ok(true)
}
