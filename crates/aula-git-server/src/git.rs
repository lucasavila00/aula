//! Runs the program git.

use std::collections::BTreeMap;
use std::io::{self, Write as _};
use std::path::Path;
use std::process::{Command, Output, Stdio};

use aula_cloud_s2s_contract::CommitId;

/// The one git of the server.
const GIT: &str = "/usr/bin/git";
/// The branch that only a publish moves.
pub(crate) const MAIN: &str = "refs/heads/main";
/// The start of the ref of a draft.
pub(crate) const BRANCH: &str = "refs/heads/";

/// Git syncs each file of an object and of a ref to the disk before it ends. By default it does not
/// sync the refs and the objects of a small push.
const ON_DISK: &str = "core.fsync=committed,reference";

/// Git reads each commit from its object. The maintenance that git starts after a push can pack a
/// commit while another command runs. With a commit graph, that command then fails: "commit … exists
/// in commit-graph but not in the object database".
const NO_GRAPH: &str = "core.commitGraph=false";

/// The command git with an empty environment: no configuration of the machine or the user.
pub(crate) fn command() -> Command {
    let mut command = Command::new(GIT);
    command
        .env_clear()
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .args(["-c", ON_DISK, "-c", NO_GRAPH]);
    command
}

/// `command` in the bare repository `folder`.
pub(crate) fn command_in(folder: &Path) -> Command {
    let mut command = command();
    command.arg("--git-dir").arg(folder);
    command
}

/// Where git runs.
pub(crate) enum Git<'a> {
    /// In this bare repository.
    In(&'a Path),
    /// In the repository of the hook: the environment that git gave to the hook also names the
    /// folder of the new objects.
    Hook,
}

impl Git<'_> {
    fn output(&self, args: &[&str], input: &str) -> io::Result<Output> {
        let mut command = match self {
            Self::In(folder) => command_in(folder),
            Self::Hook => Command::new(GIT),
        };
        let mut child = command
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let written =
            child.stdin.take().map_or(Ok(()), |mut stdin| stdin.write_all(input.as_bytes()));
        let output = child.wait_with_output()?;
        // When git stops before it reads its whole input, its own message is the useful one.
        if output.status.success() {
            written?;
        }
        Ok(output)
    }

    /// The standard output of a command that must succeed.
    pub(crate) fn run(&self, args: &[&str], input: &str) -> io::Result<String> {
        let output = self.output(args, input)?;
        if !output.status.success() {
            return Err(failure(args, &output));
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    /// The standard output of a command that says no with the exit code 1: `None`.
    fn asked(&self, args: &[&str]) -> io::Result<Option<String>> {
        let output = self.output(args, "")?;
        match output.status.code() {
            Some(0) => Ok(Some(String::from_utf8_lossy(&output.stdout).trim().to_owned())),
            Some(1) => Ok(None),
            _ => Err(failure(args, &output)),
        }
    }

    /// Whether `old` is `new` or is in its history.
    pub(crate) fn is_ancestor(&self, old: &CommitId, new: &CommitId) -> io::Result<bool> {
        let args = ["merge-base", "--is-ancestor", old.as_str(), new.as_str()];
        Ok(self.asked(&args)?.is_some())
    }

    /// The tree of the merge of `one` and `other`. No ref moves. `None`: a conflict, or the two have no common commit.
    pub(crate) fn merged(&self, one: &CommitId, other: &CommitId) -> io::Result<Option<String>> {
        let (one, other) = (one.as_str(), other.as_str());
        // With no common commit, `merge-tree` fails.
        if self.asked(&["merge-base", one, other])?.is_none() {
            return Ok(None);
        }
        self.asked(&["merge-tree", "--write-tree", one, other])
    }

    /// Each ref of the repository and its commit.
    pub(crate) fn refs(&self) -> io::Result<BTreeMap<String, CommitId>> {
        let listed = self.run(&["for-each-ref", "--format=%(objectname) %(refname)"], "")?;
        listed
            .lines()
            .map(|line| {
                line.split_once(' ')
                    .and_then(|(id, name)| Some((name.to_owned(), CommitId::parse(id)?)))
                    .ok_or_else(|| io::Error::other(format!("git gave the ref {line:?}")))
            })
            .collect()
    }
}

/// The error of a git command that failed.
pub(crate) fn failure(args: &[&str], output: &Output) -> io::Error {
    io::Error::other(format!(
        "git {}: {}: {}",
        args.join(" "),
        output.status,
        String::from_utf8_lossy(&output.stderr).trim()
    ))
}
