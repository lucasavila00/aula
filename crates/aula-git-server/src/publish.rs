//! Publish and Close. Each checks the refs and moves them in one ref transaction of git, which
//! checks them again: a push can come between.

use std::collections::{BTreeMap, HashSet};
use std::io;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::git::{BRANCH, Git, MAIN};
use crate::ids::{CommitId, RepositoryId};
use crate::repositories::{Error, Repositories};

const NO_DRAFT: &str = "the project has no such draft";
const MAIN_MOVED: &str = "main moved: merge main into the draft, then review the new diff";
const DRAFT_MOVED: &str = "the draft moved: review its new changes, then publish it";

/// A publish that a person asks for.
pub struct Publish<'a> {
    /// The draft: the name of its branch.
    pub draft: &'a str,
    /// The head of the draft that the person reviewed.
    pub commit: &'a CommitId,
    /// The commit of `main` on the other side of the reviewed diff. `None` before the first publish.
    pub base: Option<&'a CommitId>,
    /// The title of the version.
    pub title: &'a str,
    /// The email of the person, or the subject of the session when it has no email.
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

/// A commit of `main`: what Publish and Close read of a version.
struct Version {
    commit: CommitId,
    source: CommitId,
    /// Its committer time, in Unix seconds.
    time: u64,
}

type Refs = BTreeMap<String, CommitId>;

impl Repositories {
    /// Publishes the head of a draft: one commit on `main`, and the archive ref of the version. It
    /// blocks its thread.
    pub fn publish(
        &self,
        repository: &RepositoryId,
        publish: &Publish<'_>,
    ) -> Result<Published, Error> {
        let Publish { draft, commit, base, .. } = *publish;
        let refused = |reason: &str| Err(Error::Refused(reason.to_owned()));
        let _turn = self.turn();
        let folder = self.existing(repository)?;
        let git = Git::In(&folder);
        let refs = git.refs()?;
        if head(&refs, draft)? != commit {
            return refused(DRAFT_MOVED);
        }
        let main = refs.get(MAIN);
        if main != base {
            return refused(MAIN_MOVED);
        }
        let versions = versions(&git, main)?;
        // The source of a version and its commit of main have the same tree: a draft can go on from
        // each of the two.
        if let Some(newest) = versions.first()
            && !git.is_ancestor(&newest.commit, commit)?
            && !git.is_ancestor(&newest.source, commit)?
        {
            return refused(MAIN_MOVED);
        }
        let squashed = squashed(&git, commit, &versions)?;
        if squashed.is_empty() {
            return Err(Error::Refused(format!(
                "the draft has nothing new to publish: version {} has it",
                versions.len()
            )));
        }
        let version = versions.len() + 1;
        let tree = git.run(&["rev-parse", "--verify", &format!("{commit}^{{tree}}")], "")?;
        let object = self.commit_object(tree.trim(), publish, &squashed)?;
        let written = git.run(&["hash-object", "-t", "commit", "-w", "--stdin"], &object)?;
        let new = CommitId::parse(written.trim())
            .ok_or_else(|| io::Error::other(format!("git gave the commit {written:?}")))?;
        let moved = transaction(
            &git,
            &[
                main.map_or_else(
                    || format!("create {MAIN} {new}"),
                    |main| format!("update {MAIN} {new} {main}"),
                ),
                format!("create refs/archive/{draft}/published-{version} {commit}"),
                format!("verify {BRANCH}{draft} {commit}"),
            ],
        );
        if let Err(error) = moved {
            // A push of the draft came between: say so.
            if head(&git.refs()?, draft)? != commit {
                return refused(DRAFT_MOVED);
            }
            return Err(error.into());
        }
        Ok(Published { version, commit: new })
    }

    /// Closes a draft: an archive ref at its head, which must still be `commit`. Nothing when it is
    /// closed already. It blocks its thread.
    pub fn close(
        &self,
        repository: &RepositoryId,
        draft: &str,
        commit: &CommitId,
    ) -> Result<(), Error> {
        const MOVED: &str = "the draft moved: load its page again";
        let refused = |reason: &str| Err(Error::Refused(reason.to_owned()));
        let _turn = self.turn();
        let folder = self.existing(repository)?;
        let git = Git::In(&folder);
        let refs = git.refs()?;
        if head(&refs, draft)? != commit {
            return refused(MOVED);
        }
        if is_closed(&refs, &versions(&git, refs.get(MAIN))?, draft, commit) {
            return Ok(());
        }
        let archive = format!("refs/archive/{draft}/closed-{}", now()?);
        if refs.contains_key(&archive) {
            // The draft was closed, pushed and closed again in one second.
            return refused("the draft could not be closed: close it again");
        }
        let moved = transaction(
            &git,
            &[format!("create {archive} {commit}"), format!("verify {BRANCH}{draft} {commit}")],
        );
        if let Err(error) = moved {
            if head(&git.refs()?, draft)? != commit {
                return refused(MOVED);
            }
            return Err(error.into());
        }
        Ok(())
    }

    fn existing(&self, repository: &RepositoryId) -> Result<PathBuf, Error> {
        self.find(repository)
            .ok_or_else(|| Error::Refused(format!("there is no repository {repository}")))
    }

    /// The bytes of the commit of `main` of a publish.
    fn commit_object(
        &self,
        tree: &str,
        publish: &Publish<'_>,
        squashed: &[(CommitId, String)],
    ) -> io::Result<String> {
        let host = self.host();
        let name = publish.published_by.replace(['<', '>', '\r', '\n'], "").trim().to_owned();
        let email = if name.contains('@') { name.clone() } else { format!("{name}@{host}") };
        let when = format!("{} +0000", now()?);
        let parent = publish.base.map_or_else(String::new, |base| format!("parent {base}\n"));
        let message = message(publish, squashed)?;
        Ok(format!(
            "tree {tree}\n{parent}author {name} <{email}> {when}\ncommitter aula-cloud <aula-cloud@{host}> {when}\n\n{message}"
        ))
    }
}

/// The head of a draft.
fn head<'a>(refs: &'a Refs, draft: &str) -> Result<&'a CommitId, Error> {
    refs.get(&format!("{BRANCH}{draft}"))
        .filter(|_| draft != "main")
        .ok_or_else(|| Error::Refused(NO_DRAFT.to_owned()))
}

/// Moves refs: all of them, or none.
fn transaction(git: &Git<'_>, updates: &[String]) -> io::Result<()> {
    let input = format!("start\n{}\nprepare\ncommit\n", updates.join("\n"));
    git.run(&["update-ref", "--stdin"], &input).map(|_| ())
}

fn now() -> io::Result<u64> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|time| time.as_secs())
        .map_err(io::Error::other)
}

/// The versions of `main`, newest first.
fn versions(git: &Git<'_>, main: Option<&CommitId>) -> io::Result<Vec<Version>> {
    let Some(main) = main else {
        return Ok(Vec::new());
    };
    let format = "--format=%H %ct %(trailers:key=Source,valueonly,separator=)";
    let log = git.run(&["log", "--first-parent", format, main.as_str()], "")?;
    log.lines()
        .map(|line| {
            version(line).ok_or_else(|| {
                io::Error::other(format!("a commit of main is not a version: {line}"))
            })
        })
        .collect()
}

/// The version of a line `<commit> <time> <source>`.
fn version(line: &str) -> Option<Version> {
    let mut parts = line.split(' ');
    Some(Version {
        commit: CommitId::parse(parts.next()?)?,
        time: parts.next()?.parse().ok()?,
        source: CommitId::parse(parts.next()?)?,
    })
}

/// The commits that a publish of `commit` squashes, oldest first, each with its subject: those that
/// no version has. After a merge by hand, the draft can also have the sources of earlier versions.
fn squashed(
    git: &Git<'_>,
    commit: &CommitId,
    versions: &[Version],
) -> io::Result<Vec<(CommitId, String)>> {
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
            id.map(|id| (id, subject))
                .ok_or_else(|| io::Error::other(format!("git gave the commit {entry:?}")))
        })
        .collect()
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
fn message(publish: &Publish<'_>, squashed: &[(CommitId, String)]) -> io::Result<String> {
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
        publish.base.map_or("none", CommitId::as_str),
        value("a publisher", publish.published_by)?,
        value("the version of aula", publish.aula)?,
    );
    for (commit, subject) in squashed {
        out.push_str(format!("Squashed: {commit} {}", one_line(subject)).trim_end());
        out.push('\n');
    }
    Ok(out)
}

/// Whether the newest archive ref of `draft` at its head `commit` is of a close.
fn is_closed(refs: &Refs, versions: &[Version], draft: &str, commit: &CommitId) -> bool {
    let start = format!("refs/archive/{draft}/");
    let archives = || {
        refs.iter()
            .filter(|(_, at)| *at == commit)
            .filter_map(|(name, _)| name.strip_prefix(&start))
    };
    let closed =
        archives().filter_map(|name| name.strip_prefix("closed-")?.parse::<u64>().ok()).max();
    let published = archives()
        .filter_map(|name| name.strip_prefix("published-")?.parse::<usize>().ok())
        .filter_map(|number| versions.get(versions.len().checked_sub(number)?))
        .map(|version| version.time)
        .max();
    closed.is_some() && closed >= published
}
