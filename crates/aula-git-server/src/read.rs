//! What the pages of aula-cloud read of a repository, with the library `gix`: the refs, the versions
//! of `main`, the commits, the trees and the files. Each function reads the disk and blocks its thread.
//!
//! An id or a name that does not exist gives `None`, or an empty list. An error is a repository that
//! cannot be read.

use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use std::{fs, io};

use gix::object::Kind;
use gix::object::tree::EntryKind;
use gix::objs::{CommitRef, TreeRef};

use crate::git::{BRANCH, Git, MAIN};
use crate::ids::{CommitId, RepositoryId};
use crate::repositories::Repositories;

/// The start of the ref of a draft that was published or closed.
pub(crate) const ARCHIVE: &str = "refs/archive/";

/// The state of a draft.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DraftState {
    /// It is not published, and its head is not closed.
    Open,
    /// It is a version. It takes no more commits.
    Published,
    /// Its head is closed. A push opens it again.
    Closed,
}

/// The refs of a repository: `main`, the drafts and their archive.
#[derive(Debug)]
pub struct Refs(pub(crate) BTreeMap<String, CommitId>);

impl Refs {
    /// The commit of `main`, or `None` before the first publish.
    pub fn main(&self) -> Option<&CommitId> {
        self.0.get(MAIN)
    }

    /// The head of a branch: a draft or `main`.
    pub fn branch(&self, name: &str) -> Option<&CommitId> {
        self.0.get(&format!("{BRANCH}{name}"))
    }

    /// Each branch and its head, `main` too, in the order of the names.
    pub fn branches(&self) -> impl Iterator<Item = (&str, &CommitId)> {
        self.0.iter().filter_map(|(name, commit)| Some((name.strip_prefix(BRANCH)?, commit)))
    }

    /// The state of the draft `draft` with the head `commit`.
    pub fn state(&self, draft: &str, commit: &CommitId) -> DraftState {
        if self.published(draft).is_some() {
            return DraftState::Published;
        }
        if self.closed(draft, commit).is_some() { DraftState::Closed } else { DraftState::Open }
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

/// A commit of a draft that a version has.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Squashed {
    /// The commit.
    pub commit: CommitId,
    /// The first line of its message.
    pub subject: String,
}

/// A person of a commit.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Signature {
    /// The name.
    pub name: String,
    /// The email.
    pub email: String,
    /// The time, in Unix seconds.
    pub time: i64,
}

/// A commit.
#[derive(Clone, Debug, PartialEq, Eq)]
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
}

/// What an entry of a folder is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntryType {
    /// A folder.
    Tree,
    /// A file.
    Blob,
    /// A program.
    Exec,
    /// A symbolic link.
    Symlink,
    /// A commit of another repository.
    Gitlink,
}

/// An entry of a folder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    /// Its name.
    pub name: String,
    /// Its mode, as git writes it.
    pub mode: &'static str,
    /// The id of its object.
    pub id: String,
    /// What it is.
    pub kind: EntryType,
}

/// A repository, open to read. More than one thread can use it.
pub struct Repository {
    pub(crate) folder: PathBuf,
    git: gix::ThreadSafeRepository,
}

impl Repositories {
    /// The ids of the repositories, in the order of the letters.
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
        ids.sort_by_cached_key(|id| (id.as_str().to_lowercase(), id.as_str().to_owned()));
        Ok(ids)
    }

    /// The repository, or `None` when there is no such repository.
    pub fn read(&self, repository: &RepositoryId) -> io::Result<Option<Repository>> {
        let Some(folder) = self.find(repository) else { return Ok(None) };
        // No configuration of the machine or the user, and no environment.
        let options = gix::open::Options::isolated().open_path_as_is(true);
        let git =
            gix::ThreadSafeRepository::open_opts(&folder, options).map_err(io::Error::other)?;
        Ok(Some(Repository { folder, git }))
    }
}

impl Repository {
    /// The refs.
    pub fn refs(&self) -> io::Result<Refs> {
        let git = self.git.to_thread_local();
        let references = git.references().map_err(io::Error::other)?;
        let mut refs = BTreeMap::new();
        for reference in references.all().map_err(io::Error::other)? {
            let reference = reference.map_err(io::Error::other)?;
            if let Some(id) = reference.try_id() {
                refs.insert(reference.name().as_bstr().to_string(), id.detach().into());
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
            parents: commit.parents().map(CommitId::from).collect(),
        }))
    }

    /// The commits of a branch or of a commit id, newest first, along the first parents: at most
    /// `limit`, after `offset` commits.
    pub fn log(&self, at: &str, offset: usize, limit: usize) -> io::Result<Vec<Commit>> {
        let mut commits = Vec::new();
        let mut next = self.resolve(at)?;
        for index in 0..offset.saturating_add(limit) {
            let Some(commit) = next.map_or(Ok(None), |id| self.commit(&id))? else { break };
            next = commit.parents.first().cloned();
            if index >= offset {
                commits.push(commit);
            }
        }
        Ok(commits)
    }

    /// The first new commit of the draft `draft`: the oldest one along its first parents that no other
    /// branch has, or its head when each branch has it. It runs git.
    pub fn first_new(&self, draft: &str) -> io::Result<Option<Commit>> {
        let Some(head) = self.refs()?.branch(draft).cloned() else { return Ok(None) };
        let other = format!("--exclude={draft}");
        let args = ["rev-list", "--first-parent", "--reverse", head.as_str(), "--not", &other];
        let new = Git::In(&self.folder).run(&[&args[..], &["--branches"]].concat(), "")?;
        self.commit(&new.lines().next().and_then(CommitId::parse).unwrap_or(head))
    }

    /// The first branch, in the order of the names, whose history has `commit`. It runs git.
    pub fn branch_with(&self, commit: &CommitId) -> io::Result<Option<String>> {
        let contains = format!("--contains={}", commit.as_str());
        let args = ["for-each-ref", &contains, "--format=%(refname)", BRANCH];
        let found = Git::In(&self.folder).run(&args, "")?;
        Ok(found.lines().find_map(|name| name.strip_prefix(BRANCH)).map(str::to_owned))
    }

    /// The versions of `main`, newest first.
    pub fn versions(&self, refs: &Refs) -> io::Result<Vec<Version>> {
        let Some(main) = refs.main() else { return Ok(Vec::new()) };
        let log = self.log(main.as_str(), 0, usize::MAX)?;
        let count = log.len();
        log.iter()
            .enumerate()
            .map(|(at, commit)| {
                version(commit, count - at).ok_or_else(|| {
                    io::Error::other(format!("the commit {} of main is not a version", commit.id))
                })
            })
            .collect()
    }

    /// The newest of `versions` that the history of `commit` has: its commit of `main`, or the head of
    /// the draft that it published. The two have the same tree.
    pub fn base<'v>(
        &self,
        commit: &CommitId,
        versions: &'v [Version],
    ) -> io::Result<Option<&'v Version>> {
        let mut history = HashSet::new();
        let mut next = vec![commit.clone()];
        while let Some(id) = next.pop() {
            if !history.contains(&id)
                && let Some(commit) = self.commit(&id)?
            {
                history.insert(id);
                next.extend(commit.parents);
            }
        }
        Ok(versions
            .iter()
            .find(|version| history.contains(&version.commit) || history.contains(&version.source)))
    }

    /// The entries of the folder `id`, in the order of git. The id of a commit gives its root folder.
    pub fn tree(&self, id: &str) -> io::Result<Option<Vec<Entry>>> {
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
            let (mode, kind) = match entry.mode.kind() {
                EntryKind::Tree => ("40000", EntryType::Tree),
                EntryKind::Blob => ("100644", EntryType::Blob),
                EntryKind::BlobExecutable => ("100755", EntryType::Exec),
                EntryKind::Link => ("120000", EntryType::Symlink),
                EntryKind::Commit => ("160000", EntryType::Gitlink),
            };
            Entry { name: entry.filename.to_string(), mode, id: entry.oid.to_string(), kind }
        });
        Ok(Some(entries.collect()))
    }

    /// The bytes of the file with the object `id`.
    pub fn blob(&self, id: &str) -> io::Result<Option<Vec<u8>>> {
        let object = self.object(id)?.filter(|(kind, _)| *kind == Kind::Blob);
        Ok(object.map(|(_, data)| data))
    }

    /// The folder at `path` of a branch or of a commit id: the id of its tree. An empty path is the
    /// root.
    pub fn folder(&self, at: &str, path: &str) -> io::Result<Option<String>> {
        let entry = self.entry(at, path)?;
        Ok(entry.filter(|(_, kind)| *kind == EntryType::Tree).map(|(id, _)| id))
    }

    /// The file at `path` of a branch or of a commit id. A symbolic link gives its text.
    pub fn file(&self, at: &str, path: &str) -> io::Result<Option<Vec<u8>>> {
        self.entry(at, path)?.map_or(Ok(None), |(id, _)| self.blob(&id))
    }

    fn entry(&self, at: &str, path: &str) -> io::Result<Option<(String, EntryType)>> {
        let commit = self.resolve(at)?.map_or(Ok(None), |id| self.commit(&id))?;
        let mut found = commit.map(|commit| (commit.tree, EntryType::Tree));
        for name in path.split('/').filter(|name| !name.is_empty()) {
            let Some((id, EntryType::Tree)) = found else { return Ok(None) };
            found = self
                .tree(&id)?
                .unwrap_or_default()
                .into_iter()
                .find(|entry| entry.name == name)
                .map(|entry| (entry.id, entry.kind));
        }
        Ok(found)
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

fn signature(signature: &gix::actor::SignatureRef<'_>) -> Signature {
    Signature {
        name: signature.name.to_string(),
        email: signature.email.to_string(),
        time: signature.seconds(),
    }
}

/// The version `number` of a commit of `main`, or `None` when its message is not that of a version.
fn version(commit: &Commit, number: usize) -> Option<Version> {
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
    Some(Version { number, commit, time, title, draft, source, base, published_by, aula, squashed })
}
