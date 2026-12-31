//! Publish, Close, and the merge of a new version into a draft. Each checks the refs and moves them in one ref
//! transaction of git, which checks them again: a push can come between.

use std::collections::{BTreeSet, HashSet};
use std::io;
use std::time::{SystemTime, UNIX_EPOCH};

use aula_cloud_rules::drafts::{DraftState, is_behind, is_draft};
use aula_cloud_rules::git::{CommitId, RepositoryId, Squashed, Version, not_in_draft};

use crate::git::{BRANCH, Git, MAIN};
use crate::read::{ARCHIVE, Refs, Repository};
use crate::repositories::{Error, Repositories};

const NO_DRAFT: &str = "the project has no such draft";
const CLOSED: &str = "the draft is closed: it opens again when your agent changes it";
const DRAFT_MOVED: &str = "the draft has a new revision: review it, then publish it";

/// A publish that a person asks for.
pub struct Publish<'a> {
    /// The draft: the name of its branch.
    pub draft: &'a str,
    /// The head of the draft that the person reviewed.
    pub commit: &'a CommitId,
    /// The title of the version.
    pub title: &'a str,
    /// The email of the person.
    pub published_by: &'a str,
    /// The version of aula that built `commit`.
    pub aula: &'a str,
}

/// A version that a publish made.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Published {
    /// The number of the version: 1 is the first.
    pub version: usize,
    /// The new commit of `main`.
    pub commit: CommitId,
}

/// A merge of a version into a draft, before a ref has it.
pub struct Merged {
    /// The id of its tree.
    pub tree: String,
    /// The text of its `aula.json`. `None`: it has no such file.
    pub aula_json: Option<String>,
    /// The head of the draft.
    pub draft: MergedSide,
    /// The commit of the version.
    pub version: MergedSide,
}

/// One of the two commits of a merge.
pub struct MergedSide {
    /// The text of its `aula.json`. `None`: it has no such file.
    pub aula_json: Option<String>,
    /// The path of each file that is not the same in this commit and in the merge.
    pub different: BTreeSet<String>,
}

impl Repositories {
    /// Publishes the head of a draft: one commit on `main`, and the archive ref of the version. It
    /// blocks its thread.
    pub fn publish(
        &self,
        repository: &RepositoryId,
        publish: &Publish<'_>,
    ) -> Result<Published, Error> {
        let Publish { draft, commit, .. } = *publish;
        let refused = |reason: &str| Err(Error::Refused(reason.to_owned()));
        let _turn = self.turn();
        let repository = self.existing(repository)?;
        let git = Git::In(&repository.folder);
        let refs = repository.refs()?;
        if head(&refs, draft)? != commit {
            return refused(DRAFT_MOVED);
        }
        if refs.closed(draft, commit).is_some() {
            return refused(CLOSED);
        }
        let versions = repository.versions(&refs)?;
        let base = repository.base(commit, &versions)?;
        if let Some(newest) = versions.first()
            && is_behind(&newest.commit, base.map(|base| &base.commit))
        {
            return refused(&not_in_draft(newest.number));
        }
        let squashed = repository.squashed(commit, &versions)?;
        // A version has one or more commits: the reader refuses a message with none.
        if squashed.is_empty() {
            return Err(Error::Refused(format!(
                "the draft has no change since version {}: ask your agent to change it, then publish it",
                versions.len()
            )));
        }
        let version = versions.len() + 1;
        let tree = git.run(&["rev-parse", "--verify", &format!("{commit}^{{tree}}")], "")?;
        let main = refs.main();
        let object = self.commit_object(tree.trim(), publish, main, &squashed)?;
        let new = write_commit(&git, &object)?;
        let moved = transaction(
            &git,
            &[
                main.map_or_else(
                    || format!("create {MAIN} {new}"),
                    |main| format!("update {MAIN} {new} {main}"),
                ),
                format!("create {ARCHIVE}{draft}/published-{version} {commit}"),
                format!("verify {BRANCH}{draft} {commit}"),
            ],
        );
        if let Err(error) = moved {
            // A push of the draft came between: say so.
            if head(&repository.refs()?, draft)? != commit {
                return refused(DRAFT_MOVED);
            }
            return Err(error.into());
        }
        Ok(Published { version, commit: new })
    }

    /// The merge of the version `newest` into the head `head` of a draft that has the version `base`. No ref moves. `None`:
    /// git has a conflict, or it has no right base. It blocks its thread.
    pub fn merged(
        &self,
        repository: &RepositoryId,
        head: &CommitId,
        base: Option<&Version>,
        newest: &Version,
    ) -> Result<Option<Merged>, Error> {
        let repository = self.existing(repository)?;
        let git = Git::In(&repository.folder);
        // The commit of an older version has only the version before it as a parent. For a draft that has such a version only
        // by its source, git takes an older base, and can keep a text that a version removed.
        if let Some(Version { commit, source, .. }) = base
            && !git.is_ancestor(commit, head)?
            && !git.is_ancestor(source, commit)?
        {
            return Ok(None);
        }
        let Some(tree) = git.merged(head, &newest.commit)? else { return Ok(None) };
        let side = |commit: &CommitId| -> io::Result<MergedSide> {
            Ok(MergedSide {
                aula_json: repository.aula_json(commit.as_str())?,
                different: repository.different_paths(commit.as_str(), &tree)?,
            })
        };
        Ok(Some(Merged {
            draft: side(head)?,
            version: side(&newest.commit)?,
            aula_json: repository.aula_json(&tree)?,
            tree,
        }))
    }

    /// Adds the version `newest` to the draft `draft`, whose head is `head`: a merge commit with the files of `tree`, by the
    /// person of `head`. `false`: the draft or `main` moved, and nothing changed. It blocks its thread.
    pub fn add_version(
        &self,
        repository: &RepositoryId,
        draft: &str,
        head: &CommitId,
        newest: &Version,
        tree: &str,
    ) -> Result<bool, Error> {
        let _turn = self.turn();
        let repository = self.existing(repository)?;
        let git = Git::In(&repository.folder);
        let is_there = || -> io::Result<bool> {
            let refs = repository.refs()?;
            let is_version = refs.published(draft).is_some();
            let state = DraftState::of(is_version, refs.closed(draft, head).is_some());
            Ok(state == DraftState::Open
                && refs.branch(draft) == Some(head)
                && refs.main() == Some(&newest.commit))
        };
        if !is_there()? {
            return Ok(false);
        }
        let Some(of_head) = repository.commit(head)? else { return Ok(false) };
        let person = format!("{} <{}>", of_head.committer.name, of_head.committer.email);
        let when = now()?;
        let object = format!(
            "tree {tree}\nparent {head}\nparent {}\nauthor {person} {when} +0000\ncommitter {person} {when} +0000\n\nVersion {} added\n",
            newest.commit, newest.number,
        );
        let new = write_commit(&git, &object)?;
        if let Err(error) = transaction(&git, &[format!("update {BRANCH}{draft} {new} {head}")]) {
            // A push of the draft came between.
            return if is_there()? { Err(error.into()) } else { Ok(false) };
        }
        Ok(true)
    }

    /// Closes a draft: an archive ref at its head, which must still be `commit`. It gives the time of the close, in
    /// Unix seconds. A head that is closed already does not change, and keeps its time. It blocks its thread.
    pub fn close(
        &self,
        repository: &RepositoryId,
        draft: &str,
        commit: &CommitId,
    ) -> Result<i64, Error> {
        const MOVED: &str = "the draft has a new revision: load its page again";
        let refused = |reason: &str| Err(Error::Refused(reason.to_owned()));
        let _turn = self.turn();
        let repository = self.existing(repository)?;
        let git = Git::In(&repository.folder);
        let refs = repository.refs()?;
        if head(&refs, draft)? != commit {
            return refused(MOVED);
        }
        if let Some(closed) = refs.closed(draft, commit) {
            return Ok(closed);
        }
        // A draft that was closed, pushed and closed again in one second has a close with this second: an archive ref
        // never moves, so the new one takes the next second.
        let name = |second: i64| format!("{ARCHIVE}{draft}/closed-{second}");
        let mut second = now()?;
        while refs.has(&name(second)) {
            second += 1;
        }
        let archive = name(second);
        let moved = transaction(
            &git,
            &[format!("create {archive} {commit}"), format!("verify {BRANCH}{draft} {commit}")],
        );
        if let Err(error) = moved {
            if head(&repository.refs()?, draft)? != commit {
                return refused(MOVED);
            }
            return Err(error.into());
        }
        Ok(second)
    }

    fn existing(&self, repository: &RepositoryId) -> Result<Repository, Error> {
        self.read(repository)?
            .ok_or_else(|| Error::Refused("the repository of this project is missing".to_owned()))
    }

    /// The bytes of the commit of `main` of a publish.
    fn commit_object(
        &self,
        tree: &str,
        publish: &Publish<'_>,
        main: Option<&CommitId>,
        squashed: &[Squashed],
    ) -> io::Result<String> {
        let host = self.host();
        let person = signature(publish.published_by);
        let when = format!("{} +0000", now()?);
        // git then knows that `main` has the commits of the draft.
        let parents: String = main
            .into_iter()
            .chain([publish.commit])
            .map(|parent| format!("parent {parent}\n"))
            .collect();
        let message = message(publish, main, squashed)?;
        Ok(format!(
            "tree {tree}\n{parents}author {person} {when}\ncommitter aula-cloud <aula-cloud@{host}> {when}\n\n{message}"
        ))
    }
}

/// The name and the email of the person with `email`, as a commit has them.
fn signature(email: &str) -> String {
    let person = email.replace(['<', '>', '\r', '\n'], "");
    let person = person.trim();
    format!("{person} <{person}>")
}

/// Writes the commit with the bytes `object`. No ref has it.
fn write_commit(git: &Git<'_>, object: &str) -> io::Result<CommitId> {
    let written = git.run(&["hash-object", "-t", "commit", "-w", "--stdin"], object)?;
    CommitId::parse(written.trim())
        .ok_or_else(|| io::Error::other(format!("git gave the commit {written:?}")))
}

/// The head of a draft that is not published.
fn head<'a>(refs: &'a Refs, draft: &str) -> Result<&'a CommitId, Error> {
    if let Some((version, _)) = refs.published(draft) {
        return Err(Error::Refused(format!("the draft is published as version {version}")));
    }
    refs.branch(draft)
        .filter(|_| is_draft(draft))
        .ok_or_else(|| Error::Refused(NO_DRAFT.to_owned()))
}

/// How long git waits for a ref that a push moves now. Its default is 100 ms: on a busy computer the push takes
/// more. With the lock free, git checks the ref again.
const WAIT_FOR_A_PUSH: &str = "core.filesRefLockTimeout=10000";

/// Moves refs: all of them, or none.
fn transaction(git: &Git<'_>, updates: &[String]) -> io::Result<()> {
    let input = format!("start\n{}\nprepare\ncommit\n", updates.join("\n"));
    git.run(&["-c", WAIT_FOR_A_PUSH, "update-ref", "--stdin"], &input).map(|_| ())
}

fn now() -> io::Result<i64> {
    let time = SystemTime::now().duration_since(UNIX_EPOCH).map_err(io::Error::other)?;
    i64::try_from(time.as_secs()).map_err(io::Error::other)
}

impl Repository {
    /// The text of `aula.json` in the root folder of a commit or a tree.
    fn aula_json(&self, id: &str) -> io::Result<Option<String>> {
        let root = self.tree(id)?.unwrap_or_default();
        let file = root.into_iter().find(|entry| entry.name == "aula.json");
        let bytes = file.map_or(Ok(None), |file| self.blob(&file.id))?;
        Ok(bytes.and_then(|bytes| String::from_utf8(bytes).ok()))
    }

    /// The commits that a publish of `commit` squashes, oldest first, each with its subject: those that
    /// no version has. The draft can also have the sources of earlier versions: it can start from a
    /// published draft.
    pub fn squashed(&self, commit: &CommitId, versions: &[Version]) -> io::Result<Vec<Squashed>> {
        let git = Git::In(&self.folder);
        let history = git.run(&["rev-list", commit.as_str()], "")?;
        let history: HashSet<&str> = history.lines().collect();
        let mut revisions = format!("{commit}\n");
        for version in versions {
            revisions.push_str(&format!("^{}\n", version.commit));
            if history.contains(version.source.as_str()) {
                revisions.push_str(&format!("^{}\n", version.source));
            }
        }
        let args = [
            "rev-list",
            "--reverse",
            "--date-order",
            "--no-commit-header",
            "--format=%H%n%B%x00",
            "--stdin",
        ];
        git.run(&args, &revisions)?
            .split('\0')
            .map(str::trim_start)
            .filter(|entry| !entry.is_empty())
            .map(|entry| {
                let mut lines = entry.lines();
                let id = lines.next().and_then(CommitId::parse);
                let subject = lines.next().unwrap_or_default().to_owned();
                id.map(|commit| Squashed { commit, subject })
                    .ok_or_else(|| io::Error::other(format!("git gave the commit {entry:?}")))
            })
            .collect()
    }
}

/// `text` on one line: line ends become spaces.
fn one_line(text: &str) -> String {
    text.split(['\r', '\n'])
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// The message of the commit of `main` of a version.
fn message(
    publish: &Publish<'_>,
    main: Option<&CommitId>,
    squashed: &[Squashed],
) -> io::Result<String> {
    let value = |what: &str, text: &str| {
        Some(one_line(text)).filter(|line| !line.is_empty()).ok_or_else(|| {
            io::Error::new(io::ErrorKind::InvalidInput, format!("a publish needs {what}"))
        })
    };
    let mut out = format!(
        "{}\n\nDraft: {}\nSource: {}\nBase: {}\nPublished-by: {}\nAula: {}\n",
        value("a title", publish.title)?,
        publish.draft,
        publish.commit,
        main.map_or("none", CommitId::as_str),
        value("a publisher", publish.published_by)?,
        value("the version of aula", publish.aula)?,
    );
    for Squashed { commit, subject } in squashed {
        out.push_str(format!("Squashed: {commit} {}", one_line(subject)).trim_end());
        out.push('\n');
    }
    Ok(out)
}
