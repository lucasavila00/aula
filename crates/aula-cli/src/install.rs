//! `aula install`: does the plan of `aula-install` on the disk, with the package manager on `PATH`.

use std::io::{self, ErrorKind};
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use aula_install::{
    ApplyFailure, Effect, InstallStep, PathKind, Run, StepResult, install_packages, install_skills,
    run_error, run_exit, run_missing, step_result,
};
use aula_runtime::{Disk, Files, Kind, error_text};
use nix::errno::Errno;

/// Installs aula at `version` in `folder`: the lines and the errors of the steps. A step that fails does
/// not stop the others. With `dry_run`, it changes nothing and gives what it would do.
pub fn install(folder: &str, version: &str, dry_run: bool) -> StepResult {
    let mut all = StepResult { lines: Vec::new(), failed: Vec::new() };
    let mut run = |steps: Vec<InstallStep>| {
        for step in steps {
            let done = step_result(&step, apply(&step).as_ref());
            all.lines.extend(done.lines);
            all.failed.extend(done.failed);
        }
    };
    run(install_packages(&Reads, folder, version, dry_run));
    // The packages bring the skills: this plan reads them.
    run(install_skills(&Reads, folder, dry_run));
    all
}

/// Does the effects of `step` in order, up to the first that fails.
fn apply(step: &InstallStep) -> Option<ApplyFailure> {
    let InstallStep::Apply(apply) = step else { return None };
    (0..).zip(&apply.effects).find_map(|(effect, shown)| {
        perform(&shown.effect).err().map(|reason| ApplyFailure { effect, reason })
    })
}

/// Does `effect`. The error is the reason, in the words of Node.
fn perform(effect: &Effect) -> Result<(), String> {
    match effect {
        Effect::Run(run) => start(run),
        Effect::Write(file, text) => {
            make_parent(file)?;
            told(Disk.write(Path::new(file), text.as_bytes()), || format!("open '{file}'"))
        }
        Effect::Remove(path) => {
            told(Disk.remove_file(Path::new(path)), || format!("unlink '{path}'"))
        }
        Effect::Link(at, target) => {
            let from = make_parent(at)?;
            let target = relative(from, Path::new(target));
            told(symlink(&target, at), || format!("symlink '{}' -> '{at}'", target.display()))
        }
    }
}

/// Runs a command of the package manager, with its output on the output of this program.
fn start(Run { command, args, cwd }: &Run) -> Result<(), String> {
    let ended = Command::new(command).args(args).current_dir(cwd).stdin(Stdio::null()).status();
    match ended {
        Ok(status) if status.success() => Ok(()),
        // A signal gives no code.
        Ok(status) => Err(run_exit(status.code().map_or(1, i32::cast_unsigned))),
        Err(error) if error.kind() == ErrorKind::NotFound => Err(run_missing(command)),
        Err(error) => {
            let code = error.raw_os_error().map(Errno::from_raw);
            let why = code.map_or_else(|| error.to_string(), |code| format!("{code:?}"));
            Err(run_error(command, &format!("spawn {command} {why}")))
        }
    }
}

/// Makes the folder of `path`, and gives it.
fn make_parent(path: &str) -> Result<&Path, String> {
    let parent = Path::new(path).parent().unwrap_or(Path::new("/"));
    told(Disk.make_folder(parent), || {
        // The first folder that is not there is the one that failed.
        let failed = parent.ancestors().take_while(|folder| !folder.exists()).last();
        format!("mkdir '{}'", failed.unwrap_or(parent).display())
    })?;
    Ok(parent)
}

fn told<T>(result: io::Result<T>, call: impl Fn() -> String) -> Result<T, String> {
    result.map_err(|error| error_text(&error, &call()))
}

/// The path `to` from the folder `from`. Both are absolute and have no `..`.
fn relative(from: &Path, to: &Path) -> PathBuf {
    let common = from.components().zip(to.components()).take_while(|(a, b)| a == b).count();
    let up = from.components().skip(common).map(|_| Path::new(".."));
    up.chain(to.components().skip(common).map(|part| Path::new(part.as_os_str()))).collect()
}

/// What the plan reads of the disk.
struct Reads;

/// The value of `result`: `None` when nothing is at the path.
fn found<T>(result: io::Result<T>, call: impl Fn() -> String) -> Result<Option<T>, String> {
    match result {
        Err(error) if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
            Ok(None)
        }
        result => told(result, call).map(Some),
    }
}

impl aula_install::Files for Reads {
    fn kind(&self, path: &str) -> Result<PathKind, String> {
        let kind = found(Disk.stat(Path::new(path), false), || format!("lstat '{path}'"))?;
        Ok(match kind {
            Some((Kind::File, _)) => PathKind::File,
            Some((Kind::Folder, _)) => PathKind::Folder,
            Some((Kind::Link, _)) => PathKind::Link,
            None => PathKind::Nothing,
        })
    }

    fn list(&self, folder: &str) -> Result<Option<Vec<String>>, String> {
        let entries = found(Disk.list(Path::new(folder)), || format!("scandir '{folder}'"))?;
        Ok(entries.map(|entries| {
            let mut names: Vec<String> = entries.into_iter().map(|(name, _)| name).collect();
            names.sort();
            names
        }))
    }
}
