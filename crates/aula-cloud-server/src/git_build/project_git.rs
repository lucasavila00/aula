//! What the pages, the tools and the cards ask of the git of a project: each read that the rows of `records.rs` do not
//! have, and the new repository of a project. Nothing else of them opens a repository.
//!
//! A push and a build (`making.rs`) use the repositories themselves. A publish and a close also change the rows:
//! `GitBuild::publish` and `GitBuild::close_draft` call the two functions here.

use std::io;

use aula_cloud_store::Failure;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::time_of;
use aula_git_server::{
    Commit, CommitId, Entry, EntryType, Error, Publish, Refs, Repositories, Repository, Squashed,
    Version,
};
use chrono::{DateTime, Utc};

/// Reads the disk or runs git. The other requests go on.
fn reading<T>(read: impl FnOnce() -> T) -> T {
    tokio::task::block_in_place(read)
}

/// The git of the projects.
#[derive(Clone)]
pub struct ProjectGit(Repositories);

/// What git knows of the head of a draft.
pub struct DraftHead {
    pub commit: CommitId,
    /// The first line of its message.
    pub subject: String,
    /// The checked email of its person.
    pub person: String,
    pub time: DateTime<Utc>,
    /// When a person closed the draft at this head.
    pub closed: Option<DateTime<Utc>>,
}

impl ProjectGit {
    pub const fn new(repositories: Repositories) -> Self {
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
    pub async fn refs(&self, project: &ProjectId) -> Result<Refs, Failure> {
        self.read(project, Repository::refs)
    }

    /// The head of the draft `branch`, or `None` when there is no such draft.
    pub async fn draft_head(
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
    pub async fn first_new(
        &self,
        project: &ProjectId,
        branch: &str,
    ) -> Result<Option<Commit>, Failure> {
        self.read(project, |git| git.first_new(branch))
    }

    /// The commits of a branch or of a commit id, newest first: at most `limit`, after `offset` commits.
    pub async fn log(
        &self,
        project: &ProjectId,
        at: &str,
        offset: usize,
        limit: usize,
    ) -> Result<Vec<Commit>, Failure> {
        self.read(project, |git| git.log(at, offset, limit))
    }

    /// The commit `id`.
    pub async fn commit(
        &self,
        project: &ProjectId,
        id: &CommitId,
    ) -> Result<Option<Commit>, Failure> {
        self.read(project, |git| git.commit(id))
    }

    /// The versions with their commits, newest first.
    pub async fn versions(&self, project: &ProjectId) -> Result<Vec<Version>, Failure> {
        self.read(project, |git| git.versions(&git.refs()?))
    }

    /// The newest version in the history of `commit`.
    pub async fn base(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<Version>, Failure> {
        self.read(project, |git| {
            let versions = git.versions(&git.refs()?)?;
            Ok(git.base(commit, &versions)?.cloned())
        })
    }

    /// The commits that a publish of `commit` puts in its version, oldest first.
    pub async fn squashed(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Vec<Squashed>, Failure> {
        self.read(project, |git| git.squashed(commit, &git.versions(&git.refs()?)?))
    }

    /// The first branch whose history has `commit`.
    pub async fn branch_with(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<String>, Failure> {
        self.read(project, |git| git.branch_with(commit))
    }

    /// The entries of the folder `id`. The id of a commit gives its root folder.
    pub async fn tree(&self, project: &ProjectId, id: &str) -> Result<Option<Vec<Entry>>, Failure> {
        self.read(project, |git| git.tree(id))
    }

    /// The path of each file of the folder `tree`, or of the root folder of a branch or of a commit id `at`.
    pub async fn paths(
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

    /// The bytes of the file with the object `id`.
    pub async fn blob(&self, project: &ProjectId, id: &str) -> Result<Option<Vec<u8>>, Failure> {
        self.read(project, |git| git.blob(id))
    }

    /// The bytes of the file at `path` of a branch or of a commit id.
    pub async fn file(
        &self,
        project: &ProjectId,
        at: &str,
        path: &str,
    ) -> Result<Option<Vec<u8>>, Failure> {
        self.read(project, |git| git.file(at, path))
    }

    /// Makes the repository of a project, with no commit.
    pub async fn create(&self, project: &ProjectId) -> Result<(), Failure> {
        Ok(reading(|| self.0.create(project.repository()))?)
    }

    /// Publishes the head of a draft: the new version, or why git refuses it.
    pub async fn publish(
        &self,
        project: &ProjectId,
        publish: &Publish<'_>,
    ) -> Result<Result<Version, String>, Failure> {
        let published = match reading(|| self.0.publish(project.repository(), publish)) {
            Ok(published) => published,
            Err(Error::Refused(why)) => return Ok(Err(why)),
            Err(Error::Failed(error)) => return Err(error.into()),
        };
        let mut versions = self.versions(project).await?.into_iter();
        let version = versions.find(|version| version.commit == published.commit);
        Ok(Ok(version.ok_or("the new version is not in main")?))
    }

    /// Closes a draft at its head `commit`: the time of the close, or why git refuses it. A draft that is closed
    /// already keeps its time.
    pub async fn close(
        &self,
        project: &ProjectId,
        branch: &str,
        commit: &CommitId,
    ) -> Result<Result<DateTime<Utc>, String>, Failure> {
        match reading(|| self.0.close(project.repository(), branch, commit)) {
            Ok(time) => Ok(Ok(time_of(time))),
            Err(Error::Refused(why)) => Ok(Err(why)),
            Err(Error::Failed(error)) => Err(error.into()),
        }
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
