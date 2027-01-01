//! The reads of a repository, with the library `gix`: the refs, the versions of `main`, the commits, the trees
//! and the files. Each function reads the disk and blocks its thread.
//!
//! An id or a name that does not exist gives `None`, or an empty list. An error is a repository that cannot be
//! read. `squashed` asks the program git, which fails for a commit that does not exist.

use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use std::{fs, io};

use aula_cloud_rules::drafts::{is_behind, is_draft};
use aula_cloud_rules::git::{
    CodeEntryKind, Commit, CommitId, FolderEntry, RepositoryId, Signature, Squashed,
};
use gix::object::Kind;
use gix::object::tree::EntryKind;
use gix::objs::{CommitRef, TreeRef};

use crate::git::{BRANCH, Git, MAIN};
use crate::repositories::Repositories;

/// The start of the ref of a draft that was published or closed.
pub(crate) const ARCHIVE: &str = "refs/archive/";

/// The refs of a repository: `main`, the drafts and their archive.
#[derive(Debug)]
pub struct Refs(pub(crate) BTreeMap<String, CommitId>);

impl Refs {
    /// The commit of `main`, or `None` before the first publish.
    pub fn main(&self) -> Option<&CommitId> {
        self.0.get(MAIN)
    }

    /// The head of a draft.
    pub fn draft(&self, name: &str) -> Option<&CommitId> {
        self.branch(name).filter(|_| is_draft(name))
    }

    /// Each draft and its head, in the order of the names.
    pub fn drafts(&self) -> impl Iterator<Item = (&str, &CommitId)> {
        let branches = self.0.iter();
        let branches =
            branches.filter_map(|(name, commit)| Some((name.strip_prefix(BRANCH)?, commit)));
        branches.filter(|(name, _)| is_draft(name))
    }

    /// The head of a branch: a draft or `main`.
    fn branch(&self, name: &str) -> Option<&CommitId> {
        self.0.get(&format!("{BRANCH}{name}"))
    }

    /// When the draft `draft` was closed at the head `commit`, in Unix seconds. `None`: a head that nobody closed.
    pub fn closed(&self, draft: &str, commit: &CommitId) -> Option<i64> {
        let start = format!("{ARCHIVE}{draft}/closed-");
        let closed = self.0.iter().filter(|(_, at)| *at == commit);
        closed.filter_map(|(name, _)| name.strip_prefix(&start)?.parse().ok()).max()
    }

    /// The newest version that the draft `draft` is, and the head that was published. `None` when the
    /// draft is not published.
    pub(crate) fn published(&self, draft: &str) -> Option<(usize, &CommitId)> {
        let start = format!("{ARCHIVE}{draft}/published-");
        self.0
            .iter()
            .filter_map(|(name, head)| Some((name.strip_prefix(&start)?.parse().ok()?, head)))
            .max_by_key(|(version, _)| *version)
    }

    pub(crate) fn has(&self, name: &str) -> bool {
        self.0.contains_key(name)
    }
}

/// A repository, open to read. More than one thread can use it.
pub struct Repository {
    pub(crate) folder: PathBuf,
    git: gix::ThreadSafeRepository,
}

impl Repositories {
    /// The ids of the repositories, in no order.
    pub(crate) fn ids(&self) -> io::Result<Vec<RepositoryId>> {
        let mut ids = Vec::new();
        for entry in fs::read_dir(self.folder())? {
            let name = entry?.file_name();
            ids.extend(
                name.to_str()
                    .and_then(|name| name.strip_suffix(".git"))
                    .and_then(RepositoryId::parse),
            );
        }
        Ok(ids)
    }

    /// The repository, or `None` when there is no such repository.
    pub fn read(&self, repository: &RepositoryId) -> io::Result<Option<Repository>> {
        self.find(repository).map(Repository::open).transpose()
    }
}

impl Repository {
    /// The bare repository `folder`.
    pub(crate) fn open(folder: PathBuf) -> io::Result<Self> {
        // No configuration of the machine or the user, and no environment.
        let options = gix::open::Options::isolated().open_path_as_is(true);
        let git =
            gix::ThreadSafeRepository::open_opts(&folder, options).map_err(io::Error::other)?;
        Ok(Self { folder, git })
    }

    /// The refs.
    pub fn refs(&self) -> io::Result<Refs> {
        let git = self.git.to_thread_local();
        let references = git.references().map_err(io::Error::other)?;
        let mut refs = BTreeMap::new();
        for reference in references.all().map_err(io::Error::other)? {
            let reference = reference.map_err(io::Error::other)?;
            if let Some(id) = reference.try_id() {
                refs.insert(reference.name().as_bstr().to_string(), commit_id(id.detach())?);
            }
        }
        Ok(Refs(refs))
    }

    /// The commit `id`.
    pub fn commit(&self, id: &CommitId) -> io::Result<Option<Commit>> {
        let Some((Kind::Commit, data)) = self.object(id.as_str())? else { return Ok(None) };
        let commit =
            CommitRef::from_bytes(&data, gix::hash::Kind::Sha1).map_err(io::Error::other)?;
        let message = commit.message.to_string();
        Ok(Some(Commit {
            id: id.clone(),
            tree: commit.tree.to_string(),
            message: message.strip_suffix('\n').unwrap_or(&message).to_owned(),
            author: signature(&commit.author().map_err(io::Error::other)?),
            committer: signature(&commit.committer().map_err(io::Error::other)?),
            parents: commit.parents().map(commit_id).collect::<io::Result<_>>()?,
        }))
    }

    /// The commits of a branch or of a commit id, newest first, along the first parents. Version 1 is the last one: its
    /// parent is a commit of its draft.
    pub fn log(&self, at: &str) -> io::Result<Vec<Commit>> {
        // Not by its message: a person can write the same one in a commit of a draft.
        let first = self.versions()?.pop().map(|version| version.commit);
        let mut commits = Vec::new();
        let mut next = self.resolve(at)?;
        while let Some(commit) = next.map_or(Ok(None), |id| self.commit(&id))? {
            let has_more = first.as_ref() != Some(&commit.id);
            next = commit.parents.first().filter(|_| has_more).cloned();
            commits.push(commit);
        }
        Ok(commits)
    }

    /// The first new commit of the draft `draft`: the oldest one along its first parents that no other
    /// branch has, or its head when each branch has it. It runs git.
    pub fn first_new(&self, draft: &str) -> io::Result<Option<Commit>> {
        let Some(head) = self.refs()?.draft(draft).cloned() else { return Ok(None) };
        let other = format!("--exclude={draft}");
        let args = ["rev-list", "--first-parent", "--reverse", head.as_str(), "--not", &other];
        let new = Git::In(&self.folder).run(&[&args[..], &["--branches"]].concat(), "")?;
        self.commit(&new.lines().next().and_then(CommitId::parse).unwrap_or(head))
    }

    /// The commit `commit` of the branch `branch`: a draft, or `main`. `None`: the history of the branch does not have it. It runs
    /// git.
    pub fn commit_of(&self, branch: &str, commit: &CommitId) -> io::Result<Option<Commit>> {
        let refs = self.refs()?;
        let Some((head, found)) = refs.branch(branch).zip(self.commit(commit)?) else {
            return Ok(None);
        };
        Ok(Git::In(&self.folder).is_ancestor(commit, head)?.then_some(found))
    }

    /// The versions of `main`, newest first.
    pub fn versions(&self) -> io::Result<Vec<Version>> {
        self.versions_in(&self.refs()?)
    }

    /// The versions of the `main` of `refs`, newest first.
    pub(crate) fn versions_in(&self, refs: &Refs) -> io::Result<Vec<Version>> {
        let mut versions = Vec::new();
        let mut next = refs.main().cloned();
        while let Some(commit) = next.map_or(Ok(None), |id| self.commit(&id))? {
            let version = version(&commit).ok_or_else(|| {
                io::Error::other(format!("the commit {} of main is not a version", commit.id))
            })?;
            // The parent of version 1 is a commit of its draft.
            next = version.base.as_ref().and_then(|_| commit.parents.first().cloned());
            versions.push(version);
        }
        let numbers = (1..=versions.len()).rev();
        for (version, number) in versions.iter_mut().zip(numbers) {
            version.number = number;
        }
        Ok(versions)
    }

    /// The newest version that the history of `commit` has: its commit of `main`, or the head of the draft that it
    /// published. The two have the same tree. It runs git.
    pub fn base(&self, commit: &CommitId) -> io::Result<Option<Version>> {
        Ok(self.base_in(commit, &self.versions()?)?.cloned())
    }

    /// The newest version, when the history of `commit` does not have it. `None`: it has it, or there is no version. It
    /// runs git.
    pub fn version_to_add(&self, commit: &CommitId) -> io::Result<Option<Version>> {
        Ok(self.version_to_add_in(commit, &self.versions()?)?.cloned())
    }

    /// `version_to_add`, with the versions of the repository.
    pub(crate) fn version_to_add_in<'v>(
        &self,
        commit: &CommitId,
        versions: &'v [Version],
    ) -> io::Result<Option<&'v Version>> {
        let base = self.base_in(commit, versions)?.map(|base| &base.commit);
        Ok(versions.first().filter(|newest| is_behind(&newest.commit, base)))
    }

    /// `base`, with the versions of the repository.
    fn base_in<'v>(
        &self,
        commit: &CommitId,
        versions: &'v [Version],
    ) -> io::Result<Option<&'v Version>> {
        if self.commit(commit)?.is_none() {
            return Ok(None);
        }
        let history = Git::In(&self.folder).run(&["rev-list", commit.as_str()], "")?;
        let history: HashSet<&str> = history.lines().collect();
        let has = |commit: &CommitId| history.contains(commit.as_str());
        Ok(versions.iter().find(|version| has(&version.commit) || has(&version.source)))
    }

    /// The entries of the folder `id`, in the order of git. The id of a commit gives its root folder.
    pub fn tree(&self, id: &str) -> io::Result<Option<Vec<FolderEntry>>> {
        let data = match self.object(id)? {
            Some((Kind::Tree, data)) => data,
            Some((Kind::Commit, _)) => {
                let commit = CommitId::parse(id).map_or(Ok(None), |id| self.commit(&id))?;
                return commit.map_or(Ok(None), |commit| self.tree(&commit.tree));
            }
            _ => return Ok(None),
        };
        let tree = TreeRef::from_bytes(&data, gix::hash::Kind::Sha1).map_err(io::Error::other)?;
        let entries = tree.entries;
        let entries = entries.iter().map(|entry| {
            let kind = match entry.mode.kind() {
                EntryKind::Tree => CodeEntryKind::Tree,
                EntryKind::Blob => CodeEntryKind::Blob,
                EntryKind::BlobExecutable => CodeEntryKind::Exec,
                EntryKind::Link => CodeEntryKind::Symlink,
                EntryKind::Commit => CodeEntryKind::Gitlink,
            };
            FolderEntry { name: entry.filename.to_string(), id: entry.oid.to_string(), kind }
        });
        Ok(Some(entries.collect()))
    }

    /// The bytes of the file with the object `id`.
    pub fn blob(&self, id: &str) -> io::Result<Option<Vec<u8>>> {
        let object = self.object(id)?.filter(|(kind, _)| *kind == Kind::Blob);
        Ok(object.map(|(_, data)| data))
    }

    /// The commit of a branch or of a commit id.
    fn resolve(&self, at: &str) -> io::Result<Option<CommitId>> {
        match CommitId::parse(at) {
            None => Ok(self.refs()?.branch(at).cloned()),
            id => Ok(id),
        }
    }

    /// The kind and the bytes of the object `id`.
    fn object(&self, id: &str) -> io::Result<Option<(Kind, Vec<u8>)>> {
        let Ok(id) = gix::ObjectId::from_hex(id.as_bytes()) else { return Ok(None) };
        let git = self.git.to_thread_local();
        let object = git.try_find_object(id).map_err(io::Error::other)?;
        Ok(object.map(|object| (object.kind, object.detach().data)))
    }
}

fn commit_id(id: gix::ObjectId) -> io::Result<CommitId> {
    let id = id.to_string();
    CommitId::parse(&id).ok_or_else(|| io::Error::other(format!("{id} is no id of a commit")))
}

fn signature(signature: &gix::actor::SignatureRef<'_>) -> Signature {
    Signature {
        name: signature.name.to_string(),
        email: signature.email.to_string(),
        time: signature.seconds(),
    }
}

/// A published version: a commit of `main`, from its message (`docs/contracts/git.md`).
#[derive(Clone, Debug, PartialEq, Eq)]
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

/// The version of a commit of `main`, with the number 0, or `None` when its message is not that of a version.
fn version(commit: &Commit) -> Option<Version> {
    // A text that is not empty and has no ASCII whitespace at its ends. The name of a branch can end with
    // another space of Unicode.
    let text =
        |text: &str| (!text.is_empty() && text.trim_ascii() == text).then(|| text.to_owned());
    let mut lines = commit.message.trim_end_matches('\n').split('\n');
    let title = text(lines.next()?)?;
    lines.next().filter(|line| line.is_empty())?;
    let mut value = |name: &str| lines.next()?.strip_prefix(name)?.strip_prefix(": ");
    let draft = text(value("Draft")?)?;
    let source = CommitId::parse(value("Source")?)?;
    let base = match value("Base")? {
        "none" => None,
        base => Some(CommitId::parse(base)?),
    };
    let published_by = text(value("Published-by")?)?;
    let aula = text(value("Aula")?)?;
    let squashed: Vec<_> = lines
        .map(|line| {
            let line = line.strip_prefix("Squashed: ")?;
            let (commit, subject) = match line.split_once(' ') {
                Some((commit, subject)) => (commit, text(subject)?),
                None => (line, String::new()),
            };
            Some(Squashed { commit: CommitId::parse(commit)?, subject })
        })
        .collect::<Option<_>>()?;
    if squashed.is_empty() {
        return None;
    }
    let (commit, time) = (commit.id.clone(), commit.committer.time);
    Some(Version {
        number: 0,
        commit,
        time,
        title,
        draft,
        source,
        base,
        published_by,
        aula,
        squashed,
    })
}
