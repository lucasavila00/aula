//! The `pre-receive` hook: the rules of a push. Git runs it after it reads the pack, and keeps the
//! new objects apart until it ends. The server gives it the email of the token, the file of the
//! heads and the file of its verdict in the environment.

use std::io::{self, Read as _};
use std::path::Path;
use std::process::ExitCode;
use std::{env, fs};

use crate::git::{BRANCH, Git, MAIN};
use crate::read::Refs;
use aula_cloud_s2s_contract::CommitId;

/// The name of the hook: git starts the program with it.
pub(crate) const HOOK: &str = "pre-receive";
/// The variable with the email of the token.
pub(crate) const EMAIL: &str = "AULA_GIT_EMAIL";
/// The variable with the path of the file of the verdict.
pub(crate) const VERDICT: &str = "AULA_GIT_VERDICT";
/// The variable with the path of the file of the heads: a line of `heads_text` for each `Head`.
pub(crate) const HEADS: &str = "AULA_GIT_HEADS";

/// The most bytes that a file can have.
const FILE_LIMIT: u64 = 50_000_000;

/// A commit that was the newest one of a push, and its draft.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Head {
    /// The commit.
    pub commit: CommitId,
    /// The draft: the name of its branch.
    pub draft: String,
    /// The name of the draft that people read, in one line.
    pub name: String,
}

/// The file of the heads: `<commit> <draft> <name>` in each line.
pub(crate) fn heads_text(heads: &[Head]) -> String {
    heads.iter().map(|Head { commit, draft, name }| format!("{commit} {draft} {name}\n")).collect()
}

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
    let heads = fs::read_to_string(variable(HEADS)?)?;
    let verdict = verdict(&input, &variable(EMAIL)?, &heads)?;
    verdict.write(Path::new(&variable(VERDICT)?))?;
    Ok(matches!(verdict, Verdict::Accepted(_)))
}

/// The rules of a push (`docs/contracts/git.md`). `input` has one line for each ref.
fn verdict(input: &str, email: &str, heads: &str) -> io::Result<Verdict> {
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
    let refs = Refs(git.refs()?);
    if let Some((version, head)) = refs.published(draft) {
        return Ok(Verdict::Refused(finished(&git, &refs, draft, version, head, new)?));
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
    // Git cannot have the branches `a` and `a/b`. It says so only after it keeps the objects.
    if let Some(other) = refs.0.keys().find(|name| nested(name, reference)) {
        return Ok(Verdict::Refused(format!(
            "git cannot have the draft {draft} and the draft {}: push to a new name, for example {}",
            other.trim_start_matches(BRANCH),
            draft.replace('/', "-")
        )));
    }
    // The head that the draft has now, not the one that the client saw.
    if let Some(head) = refs.0.get(reference)
        && !git.is_ancestor(head, new)?
    {
        return Ok(Verdict::Refused(format!(
            "the draft {draft} has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example {draft}-2"
        )));
    }
    if let Some(owner) = owner(&git, &refs, draft, new, heads)? {
        return Ok(Verdict::Refused(format!(
            "This commit is already {owner}.\nMake a commit first, then push the new draft."
        )));
    }
    if let Some((path, size)) = large_file(&git, new)? {
        return Ok(Verdict::Refused(format!(
            "`{path}` has {}, and a file can have {} at most: make it smaller, and take it out of each commit of this push.",
            megabytes(size),
            megabytes(FILE_LIMIT)
        )));
    }
    Ok(Verdict::Accepted(moved))
}

/// The path and the size of a file above the limit in the commits that no ref has yet. A file that a
/// later commit deletes counts too: git keeps it.
fn large_file(git: &Git<'_>, new: &CommitId) -> io::Result<Option<(String, u64)>> {
    let list = |options: &[&str]| {
        let args = [&["rev-list", "--objects"], options, &[new.as_str(), "--not", "--all"]];
        git.run(&args.concat(), "")
    };
    // The filter leaves out each file of this size or more, and git prints its id after a `~`.
    let filter = format!("--filter=blob:limit={}", FILE_LIMIT + 1);
    let listed = list(&[&filter, "--filter-print-omitted"])?;
    let Some(id) = listed.lines().find_map(|line| line.strip_prefix('~')) else {
        return Ok(None);
    };
    let size = git.run(&["cat-file", "-s", id], "")?;
    let size = size.trim().parse().map_err(io::Error::other)?;
    // Only the list with no filter has the path: `<id> <path>`.
    let named = list(&[])?;
    let path = named.lines().find_map(|line| line.strip_prefix(id)?.strip_prefix(' '));
    let path = path.ok_or_else(|| io::Error::other(format!("git gave no path of {id}")))?;
    Ok(Some((path.to_owned(), size)))
}

/// `bytes` in MB, rounded up to one decimal: a file above the limit never shows the limit.
fn megabytes(bytes: u64) -> String {
    let tenths = bytes.div_ceil(100_000);
    match tenths % 10 {
        0 => format!("{} MB", tenths / 10),
        tenth => format!("{}.{tenth} MB", tenths / 10),
    }
}

/// Where `new` is already: in a version, or in another draft than `draft`
/// (`docs/adr/56-a-commit-has-one-draft-or-one-version.md`).
fn owner(
    git: &Git<'_>,
    refs: &Refs,
    draft: &str,
    new: &CommitId,
    heads: &str,
) -> io::Result<Option<String>> {
    // The history of `main` has only the commits of the versions.
    if let Some(main) = refs.main()
        && git.is_ancestor(new, main)?
    {
        let number = git.run(&["rev-list", "--count", new.as_str()], "")?;
        return Ok(Some(format!("published as version {}", number.trim())));
    }
    let of =
        heads.lines().filter_map(|line| line.strip_prefix(new.as_str())?.get(1..)?.split_once(' '));
    let mut others = of.filter(|(other, _)| *other != draft);
    Ok(others.next().map(|(other, name)| format!("in the draft \"{name}\" ({other})")))
}

/// Whether one of the two refs is a folder of the other one.
fn nested(one: &str, other: &str) -> bool {
    let below =
        |one: &str, other: &str| one.strip_prefix(other).is_some_and(|rest| rest.starts_with('/'));
    below(one, other) || below(other, one)
}

/// Why a push of `new` to a published draft is refused: the draft is `version`, from its commit
/// `head`. It has the commands that put the new commits in a new draft.
fn finished(
    git: &Git<'_>,
    refs: &Refs,
    draft: &str,
    version: usize,
    head: &CommitId,
    new: &CommitId,
) -> io::Result<String> {
    let short = |commit: &CommitId| {
        git.run(&["rev-parse", "--short", commit.as_str()], "").map(|id| id.trim().to_owned())
    };
    // A draft that ended keeps its branch, so its name is not free.
    let is_free = |name: &String| {
        let reference = format!("{BRANCH}{name}");
        !refs.0.keys().any(|taken| *taken == reference || nested(taken, &reference))
    };
    let next = (2_u32..).map(|number| format!("{draft}-{number}")).find(is_free);
    let next = quoted(&next.ok_or_else(|| io::Error::other("no name of a draft is free"))?);
    let range = format!("{head}..{new}");
    let merges = git.run(&["rev-list", "--merges", "--max-count=1", &range], "")?;
    let start = format!("git switch -c {next} {}\n", short(new)?);
    // Main has the commits up to `head` as one commit, so the rebase takes only those after it. It
    // cannot do this when the push has a merge or does not have `head`. The new draft then keeps the
    // commits as they are.
    let commands = if merges.is_empty() && git.is_ancestor(head, new)? {
        format!("git fetch origin\n{start}git rebase --onto origin/main {}\n", short(head)?)
    } else {
        start
    };
    // Git writes a `)` after the message: the last line end keeps it off the last command.
    Ok(format!(
        "the draft {draft} is published as version {version}, so it takes no more commits. Put your new commits in a new draft:\n{commands}git push origin {next}\n"
    ))
}

/// `name` as one word of the shell. The name of a branch can have a character such as `$` or `'`.
fn quoted(name: &str) -> String {
    let plain = |b: u8| b.is_ascii_alphanumeric() || b"/._-".contains(&b);
    if name.bytes().all(plain) {
        return name.to_owned();
    }
    format!("'{}'", name.replace('\'', r"'\''"))
}
