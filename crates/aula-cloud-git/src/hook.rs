//! The `pre-receive` hook: the rules of a push. Git runs it after it reads the pack, and keeps the
//! new objects apart until it ends. The server gives it the email of the token and the file of
//! its verdict in the environment.

use std::io::{self, Read as _};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::{env, fs};

use aula_cloud_rules::git::CommitId;
use aula_diagnostic::{MEGABYTE, file_size};

use crate::git::{BRANCH, Git, MAIN};
use crate::http::FileLimit;
use crate::read::{Refs, Repository, Version};

/// The name of the hook: git starts the program with it.
pub(crate) const HOOK: &str = "pre-receive";
/// The variable with the email of the token.
pub(crate) const HOOK_EMAIL: &str = "AULA_GIT_EMAIL";
/// The variable with the path of the file of the verdict.
pub(crate) const VERDICT: &str = "AULA_GIT_VERDICT";
/// The variable with the most megabytes that a file can have.
pub(crate) const FILE_LIMIT: &str = "AULA_GIT_MAX_FILE_MEGABYTES";
/// The variable with the sentence that says where a person changes this limit.
pub(crate) const FILE_LIMIT_PLACE: &str = "AULA_GIT_FILE_LIMIT_PLACE";

/// What the hook says of a push.
pub(crate) enum Verdict {
    /// The push is refused, for this reason.
    Refused(String),
    /// The push can move the draft to this commit.
    Accepted { draft: String, commit: CommitId },
}

impl Verdict {
    fn write(&self, file: &Path) -> io::Result<()> {
        let text = match self {
            Self::Refused(reason) => format!("refused {reason}"),
            Self::Accepted { draft, commit } => format!("accepted {commit} {draft}"),
        };
        fs::write(file, text)
    }

    /// The verdict in `file`, or `None` when the hook did not run or did not end.
    pub(crate) fn read(file: &Path) -> io::Result<Option<Self>> {
        let text = fs::read_to_string(file)?;
        Ok(match text.split_once(' ') {
            Some(("refused", reason)) => Some(Self::Refused(reason.to_owned())),
            Some(("accepted", moved)) => moved.split_once(' ').and_then(|(commit, draft)| {
                Some(Self::Accepted { draft: draft.to_owned(), commit: CommitId::parse(commit)? })
            }),
            _ => None,
        })
    }
}

/// The new commit and the ref of a line of git: `<old> <new> <ref>`.
fn parse_move(line: &str) -> Option<(CommitId, &str)> {
    let (_, moved) = line.split_once(' ')?;
    let (new, reference) = moved.split_once(' ')?;
    Some((CommitId::parse(new)?, reference))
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
    let megabytes = variable(FILE_LIMIT)?.parse().map_err(io::Error::other)?;
    let limit = FileLimit { megabytes, place: variable(FILE_LIMIT_PLACE)? };
    let folder = PathBuf::from(variable("GIT_DIR")?);
    let verdict = verdict(&input, folder, &variable(HOOK_EMAIL)?, &limit)?;
    verdict.write(Path::new(&variable(VERDICT)?))?;
    Ok(matches!(verdict, Verdict::Accepted { .. }))
}

/// The rules of a push (`docs/contracts/git.md`) to the repository `folder`. `input` has one line for each ref. `limit` is
/// that of a file.
fn verdict(input: &str, folder: PathBuf, email: &str, limit: &FileLimit) -> io::Result<Verdict> {
    let refused = |reason: &str| Ok(Verdict::Refused(reason.to_owned()));
    let mut lines = input.lines();
    let (Some(line), None) = (lines.next(), lines.next()) else {
        return refused("push one draft at a time: git push origin <draft>");
    };
    let (new, reference) =
        parse_move(line).ok_or_else(|| io::Error::other(format!("git gave the line {line:?}")))?;
    let new = &new;
    if reference == MAIN {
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
        let repository = Repository::open(folder)?;
        let versions = repository.versions_in(&refs)?;
        let version = versions.into_iter().find(|one| one.number == version);
        let version = version.ok_or_else(|| io::Error::other(format!("{draft} has no version")))?;
        return Ok(Verdict::Refused(finished(&git, &refs, draft, &version, head, new)?));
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
    if !refs.0.contains_key(reference)
        && let Some(other) = taken_by(&refs, draft)
    {
        return Ok(Verdict::Refused(format!(
            "git cannot have the branch {draft} and the branch {other}: push to a new name, for example {}",
            free_name(&refs, draft)?
        )));
    }
    // The head that the draft has now, not the one that the client saw.
    if let Some(head) = refs.0.get(reference)
        && !git.is_ancestor(head, new)?
    {
        return Ok(Verdict::Refused(format!(
            "the draft {draft} has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example {}",
            free_name(&refs, draft)?
        )));
    }
    // A commit of `main` is a version, and no draft (`docs/adr/56-a-commit-has-one-build.md`).
    let versions = Repository::open(folder)?.versions_in(&refs)?;
    if let Some(version) = versions.iter().find(|version| version.commit == *new) {
        return Ok(Verdict::Refused(format!(
            "This commit is already published as version {}.\nMake a commit first, then push the new draft.",
            version.number
        )));
    }
    let FileLimit { megabytes, place } = limit;
    if let Some(path) = large_file(&git, new, megabytes.get())? {
        let most = file_size(u64::from(megabytes.get()) * MEGABYTE);
        return Ok(Verdict::Refused(format!(
            "`{path}` has more than {most}: make it smaller, and take it out of each commit of this push. {place}"
        )));
    }
    Ok(Verdict::Accepted { draft: draft.to_owned(), commit: new.clone() })
}

/// The path of a file with more than `most` megabytes in the commits that no ref has yet. A file that a
/// later commit deletes counts too: git keeps it.
fn large_file(git: &Git<'_>, new: &CommitId, most: u32) -> io::Result<Option<String>> {
    let list = |options: &[&str]| {
        let args = [&["rev-list", "--objects"], options, &[new.as_str(), "--not", "--all"]];
        git.run(&args.concat(), "")
    };
    // The filter leaves out each file of this size or more, and git prints its id after a `~`.
    let filter = format!("--filter=blob:limit={}", u64::from(most) * MEGABYTE + 1);
    let listed = list(&[&filter, "--filter-print-omitted"])?;
    let Some(id) = listed.lines().find_map(|line| line.strip_prefix('~')) else {
        return Ok(None);
    };
    // Only the list with no filter has the path: `<id> <path>`.
    let named = list(&[])?;
    let path = named.lines().find_map(|line| line.strip_prefix(id)?.strip_prefix(' '));
    let path = path.ok_or_else(|| io::Error::other(format!("git gave no path of {id}")))?;
    Ok(Some(path.to_owned()))
}

/// The branch that takes the name `name` for a new one: the branch of that name, or one that is a folder of it or in it.
/// `None`: the name is free. A draft that ended keeps its branch, and `main` is a branch also before the first publish makes
/// it.
fn taken_by<'a>(refs: &'a Refs, name: &str) -> Option<&'a str> {
    let folder = |name: &str| format!("{name}/");
    let mut branches = refs.0.keys().map(String::as_str).chain([MAIN]);
    branches.find_map(|reference| {
        let branch = reference.strip_prefix(BRANCH)?;
        let taken =
            folder(branch).starts_with(&folder(name)) || folder(name).starts_with(&folder(branch));
        taken.then_some(branch)
    })
}

/// A free name for a new draft in the place of `draft`: the first one of `<draft>-2`, the same with a `-` for each `/`,
/// `<draft>-3`, and so on.
fn free_name(refs: &Refs, draft: &str) -> io::Result<String> {
    let flat = draft.replace('/', "-");
    let mut names =
        (2_u32..).flat_map(|number| [draft, &*flat].map(|name| format!("{name}-{number}")));
    names
        .find(|name| taken_by(refs, name).is_none())
        .ok_or_else(|| io::Error::other("no name of a draft is free"))
}

/// Why a push of `new` to a published draft is refused: the draft is `version`, from its commit
/// `head`. It has the commands that put the new commits in a new draft.
fn finished(
    git: &Git<'_>,
    refs: &Refs,
    draft: &str,
    version: &Version,
    head: &CommitId,
    new: &CommitId,
) -> io::Result<String> {
    let short = |commit: &CommitId| {
        git.run(&["rev-parse", "--short", commit.as_str()], "").map(|id| id.trim().to_owned())
    };
    let next = quoted(&free_name(refs, draft)?);
    let range = format!("{head}..{new}");
    let merges = git.run(&["rev-list", "--merges", "--max-count=1", &range], "")?;
    let start = format!("git switch -c {next} {}\n", short(new)?);
    // Main has the commits up to `head`, so the rebase takes only those after it. It
    // cannot do this when the push has a merge, does not have `head`, or has the commit of the version.
    // The new draft then keeps the commits as they are.
    let commands = if merges.is_empty()
        && git.is_ancestor(head, new)?
        && !git.is_ancestor(&version.commit, new)?
    {
        format!("git fetch origin\n{start}git rebase --onto origin/main {}\n", short(head)?)
    } else {
        start
    };
    // Git writes a `)` after the message: the last line end keeps it off the last command.
    Ok(format!(
        "the draft {draft} is published as version {}, so it takes no more commits. Put your new commits in a new draft:\n{commands}git push origin {next}\n",
        version.number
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
