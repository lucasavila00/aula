//! The `pre-receive` hook: the rules of a push. Git runs it after it reads the pack, and keeps the
//! new objects apart until it ends. The server gives it the email of the token and the file of its
//! verdict in the environment.

use std::io::{self, Read as _};
use std::path::Path;
use std::process::ExitCode;
use std::{env, fs};

use crate::git::{BRANCH, Git, MAIN};
use crate::ids::CommitId;

/// The name of the hook: git starts the program with it.
pub(crate) const HOOK: &str = "pre-receive";
/// The variable with the email of the token.
pub(crate) const EMAIL: &str = "AULA_GIT_EMAIL";
/// The variable with the path of the file of the verdict.
pub(crate) const VERDICT: &str = "AULA_GIT_VERDICT";

/// What the hook says of a push.
pub(crate) enum Verdict {
    /// The push is refused, for this reason.
    Refused(String),
    /// The push can move this ref.
    Accepted(Move),
}

/// The move of one ref, from `old` (`None` for a new ref) to `new`.
pub(crate) struct Move {
    pub(crate) old: Option<CommitId>,
    pub(crate) new: CommitId,
    pub(crate) reference: String,
}

impl Verdict {
    fn write(&self, file: &Path) -> io::Result<()> {
        let text = match self {
            Self::Refused(reason) => format!("refused {reason}"),
            Self::Accepted(Move { old, new, reference }) => {
                let old = old.as_ref().map_or("none", CommitId::as_str);
                format!("accepted {old} {new} {reference}")
            }
        };
        fs::write(file, text)
    }

    /// The verdict in `file`, or `None` when the hook did not run or did not end.
    pub(crate) fn read(file: &Path) -> io::Result<Option<Self>> {
        let text = fs::read_to_string(file)?;
        Ok(match text.split_once(' ') {
            Some(("refused", reason)) => Some(Self::Refused(reason.to_owned())),
            Some(("accepted", moved)) => parse_move(moved).map(Self::Accepted),
            _ => None,
        })
    }
}

/// `<old> <new> <ref>`. An old side that is no commit id is no commit.
fn parse_move(line: &str) -> Option<Move> {
    let mut parts = line.splitn(3, ' ');
    let old = CommitId::parse(parts.next()?).filter(is_commit);
    let new = CommitId::parse(parts.next()?)?;
    let reference = parts.next()?.to_owned();
    Some(Move { old, new, reference })
}

/// Git writes the id of no commit with zeros: the new side of a deletion.
fn is_commit(id: &CommitId) -> bool {
    id.as_str().bytes().any(|b| b != b'0')
}

/// The `pre-receive` hook, when git started this program as the hook: check the push and end the
/// program with the code. Else `None`. Call it first in `main`, before any thread starts.
pub fn pre_receive() -> Option<ExitCode> {
    let program = env::args_os().next()?;
    if Path::new(&program).file_name()? != HOOK {
        return None;
    }
    Some(match check() {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(error) => {
            // Git shows it to the person who pushes.
            eprintln!("aula-cloud could not check this push: {error}");
            ExitCode::FAILURE
        }
    })
}

/// Checks the push that git gives on the standard input, and writes the verdict. Whether it passed.
fn check() -> io::Result<bool> {
    let variable =
        |name| env::var(name).map_err(|error| io::Error::other(format!("{name}: {error}")));
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    let verdict = verdict(&input, &variable(EMAIL)?)?;
    verdict.write(Path::new(&variable(VERDICT)?))?;
    Ok(matches!(verdict, Verdict::Accepted(_)))
}

/// The rules of a push (`docs/contracts/git.md`). `input` has one line for each ref.
fn verdict(input: &str, email: &str) -> io::Result<Verdict> {
    let refused = |reason: &str| Ok(Verdict::Refused(reason.to_owned()));
    let mut lines = input.lines();
    let (Some(line), None) = (lines.next(), lines.next()) else {
        return refused("push one draft at a time: git push origin <draft>");
    };
    let moved =
        parse_move(line).ok_or_else(|| io::Error::other(format!("git gave the line {line:?}")))?;
    let Move { new, reference, .. } = &moved;
    // A branch below `main` would take the name: git then cannot make `main`.
    if reference == MAIN || reference.starts_with(&format!("{MAIN}/")) {
        return refused(
            "main is protected: push a draft, and a person publishes it in the web app",
        );
    }
    let Some(draft) = reference.strip_prefix(BRANCH) else {
        return refused("push a draft: a ref of refs/heads/");
    };
    if !is_commit(new) {
        return refused("a draft is never deleted: close it in the app");
    }
    let git = Git::Hook;
    let short = |commit: &str| commit.chars().take(7).collect::<String>();
    if git.run(&["cat-file", "-t", new.as_str()], "")?.trim() != "commit" {
        return Ok(Verdict::Refused(format!(
            "commit {} of this push could not be read: push again as a normal git push",
            short(new.as_str())
        )));
    }
    // Each commit that no ref has yet, and the email of its committer.
    let commits = git.run(
        &["rev-list", "--no-commit-header", "--format=%H %ce", new.as_str(), "--not", "--all"],
        "",
    )?;
    let wrong = commits
        .lines()
        .filter_map(|line| line.split_once(' '))
        .find(|(_, committer)| *committer != email);
    if let Some((commit, committer)) = wrong {
        return Ok(Verdict::Refused(format!(
            "commit {} has the committer {committer}, but this token is for {email}.\nRun: git config user.email {email}, then amend the commit and push again.",
            short(commit)
        )));
    }
    let refs = git.refs()?;
    // Git cannot have the branches `a` and `a/b`. It says so only after it keeps the objects.
    let below =
        |one: &str, other: &str| one.strip_prefix(other).is_some_and(|rest| rest.starts_with('/'));
    if let Some(other) = refs.keys().find(|name| below(name, reference) || below(reference, name)) {
        return Ok(Verdict::Refused(format!(
            "git cannot have the draft {draft} and the draft {}: push to a new name, for example {}",
            other.trim_start_matches(BRANCH),
            draft.replace('/', "-")
        )));
    }
    // The head that the draft has now, not the one that the client saw.
    if let Some(head) = refs.get(reference)
        && !git.is_ancestor(head, new)?
    {
        return Ok(Verdict::Refused(format!(
            "the draft {draft} has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example {draft}-2"
        )));
    }
    Ok(Verdict::Accepted(moved))
}
