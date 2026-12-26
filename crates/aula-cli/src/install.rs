//! `aula install`: puts the packages of aula in a folder, with the package manager on `PATH`, writes the small files of a
//! new folder, and links the skills of `@beff/aula-method`.

use std::io::{self, ErrorKind};
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use aula_contract::INSTALL_COMMAND;
use aula_diagnostic::Diagnostic;
use aula_runtime::{Disk, Files, Kind, StepResult, TSCONFIG, error_text};
use nix::errno::Errno;

/// The disk, with the umask of the person.
const DISK: Disk = Disk { umask: 0 };

/// The package managers, by the name of their lockfile.
const LOCKFILES: [(&str, &str); 5] = [
    ("pnpm-lock.yaml", "pnpm"),
    ("yarn.lock", "yarn"),
    ("bun.lock", "bun"),
    ("bun.lockb", "bun"),
    ("package-lock.json", "npm"),
];

/// The folders that get a link to each skill.
const SKILL_FOLDERS: [&str; 2] = [".claude/skills", ".agents/skills"];

/// The folder of the skills, from the folder of the install.
const SKILLS: &str = "node_modules/@beff/aula-method/skills";

/// The `package.json` of a new folder. The package manager adds the dependencies.
const PACKAGE_JSON: &str = "{\n  \"type\": \"module\"\n}\n";

/// The `.gitignore` of a new folder.
const GITIGNORE: &str = "node_modules/\n";

/// Installs aula at `version` in `folder`, an absolute path: the lines and the errors of the steps. A step that fails
/// does not stop the others. With `dry_run`, it changes nothing and gives what it would do.
pub fn install(folder: &str, version: &str, dry_run: bool) -> StepResult {
    let done = StepResult { lines: Vec::new(), failed: Vec::new() };
    let mut install = Install { folder: Path::new(folder), dry_run, done };
    // Before the package manager, which makes a `package.json` with no type.
    install.new_file("package.json", PACKAGE_JSON);
    install.packages(version);
    install.new_file(".gitignore", GITIGNORE);
    install.new_file("tsconfig.json", TSCONFIG);
    // The packages bring the skills.
    install.skills();
    install.done
}

/// An install that runs.
struct Install<'a> {
    folder: &'a Path,
    dry_run: bool,
    done: StepResult,
}

impl Install<'_> {
    /// Does `work`, which `text` describes, and tells it. In a dry run, it only tells it. `hint` is for its error. True:
    /// it did not fail.
    fn step(
        &mut self,
        text: &str,
        hint: String,
        work: impl FnOnce() -> Result<(), String>,
    ) -> bool {
        if self.dry_run {
            self.done.lines.push(format!("would {text}"));
            return true;
        }
        match work() {
            Ok(()) => self.done.lines.push(format!("done: {text}")),
            Err(reason) => {
                self.fail(format!("cannot {text}: {reason}"), hint);
                return false;
            }
        }
        true
    }

    fn fail(&mut self, message: String, hint: String) {
        self.done.failed.push(Diagnostic::error(message).code("install-failed").hint(hint));
    }

    /// Writes `text` to the file `name` of the folder, when there is none.
    fn new_file(&mut self, name: &str, text: &str) {
        let file = self.folder.join(name);
        if exists(&file) {
            return;
        }
        let hint = format!("ask the person to allow writes to {}", self.folder.display());
        self.step(&format!("write {name}"), hint, || {
            make_parent(&file)?;
            told(DISK.write(&file, text.as_bytes()), || format!("open '{}'", file.display()))
        });
    }

    /// Adds the three packages at `version`.
    fn packages(&mut self, version: &str) {
        let folder = self.folder;
        let (manager, verb, exact) = match package_manager(folder) {
            "npm" => ("npm", "install", "--save-exact"),
            "pnpm" => ("pnpm", "add", "--save-exact"),
            other => (other, "add", "--exact"),
        };
        let packages =
            ["aula", "aula-cli", "aula-method"].map(|name| format!("@beff/{name}@{version}"));
        let args = [&[verb.to_owned(), exact.to_owned()][..], &packages].concat();
        let text = format!("run {manager} {}", args.join(" "));
        let hint = format!("fix it and run {INSTALL_COMMAND} again");
        self.step(&text, hint, || start(manager, &args, folder));
    }

    /// Links each skill of the installed `@beff/aula-method`.
    fn skills(&mut self) {
        let skills = self.folder.join(SKILLS);
        let listed = told(DISK.list(&skills), || format!("scandir '{}'", skills.display()));
        let mut skills = match listed {
            Ok(skills) => skills,
            Err(_) if self.dry_run => {
                let folders = SKILL_FOLDERS.join(" and ");
                self.done.lines.push(format!(
                    "would link each skill of {SKILLS} into {folders}, after the steps above"
                ));
                return;
            }
            Err(reason) => {
                let hint = format!(
                    "@beff/aula-method is not installed: fix the errors above and run {INSTALL_COMMAND} again"
                );
                return self.fail(format!("cannot read the skills in {SKILLS}: {reason}"), hint);
            }
        };
        skills.retain(|(_, kind)| *kind == Kind::Folder);
        skills.sort_by(|(a, _), (b, _)| a.cmp(b));
        for (skill, _) in skills {
            for folder in SKILL_FOLDERS {
                self.link(folder, &skill);
            }
        }
    }

    /// Links the skill `skill` into `skill_folder`, in place of an older link.
    fn link(&mut self, skill_folder: &str, skill: &str) {
        let name = format!("{skill_folder}/{skill}");
        let at = self.folder.join(&name);
        let target = self.folder.join(SKILLS).join(skill);
        let text = format!("link {name} to {SKILLS}/{skill}");
        let found = DISK.stat(&at, false).ok().map(|(kind, _)| kind);
        if let Some(kind @ (Kind::File | Kind::Folder)) = found {
            let kind = if kind == Kind::File { "a file" } else { "a folder" };
            let hint = format!("remove or rename {name}, then run {INSTALL_COMMAND} again");
            return self.fail(format!("cannot {text}: {name} is {kind}, not a link"), hint);
        }
        let hint = format!(
            "read the skill at {SKILLS}/{skill}/SKILL.md, or ask the person to allow writes to {skill_folder} and run {INSTALL_COMMAND} again"
        );
        let removed = found.is_none()
            || self.step(&format!("remove {name}"), hint.clone(), || {
                told(DISK.remove_file(&at), || format!("unlink '{}'", at.display()))
            });
        if removed {
            self.step(&text, hint, || {
                let target = relative(make_parent(&at)?, &target);
                told(symlink(&target, &at), || {
                    format!("symlink '{}' -> '{}'", target.display(), at.display())
                })
            });
        }
    }
}

/// The package manager of the first lockfile from `folder` upwards: npm when there is none.
fn package_manager(folder: &Path) -> &'static str {
    folder
        .ancestors()
        .find_map(|folder| LOCKFILES.into_iter().find(|(file, _)| exists(&folder.join(file))))
        .map_or("npm", |(_, manager)| manager)
}

/// True when a file, a folder or a link is at `path`.
fn exists(path: &Path) -> bool {
    DISK.stat(path, false).is_ok()
}

/// Runs a command of the package manager in `folder`, with its output on the output of this program. The error is
/// in the words of Node.
fn start(command: &str, args: &[String], folder: &Path) -> Result<(), String> {
    let ended = Command::new(command).args(args).current_dir(folder).stdin(Stdio::null()).status();
    match ended {
        Ok(status) if status.success() => Ok(()),
        // A signal gives no code.
        Ok(status) => Err(format!("it stopped with exit code {}", status.code().unwrap_or(1))),
        Err(error) if error.kind() == ErrorKind::NotFound => {
            Err(format!("{command} is not on the PATH"))
        }
        Err(error) => {
            let code = error.raw_os_error().map(Errno::from_raw);
            let why = code.map_or_else(|| error.to_string(), |code| format!("{code:?}"));
            Err(format!("cannot run {command}: spawn {command} {why}"))
        }
    }
}

/// Makes the folder of `path`, and gives it.
fn make_parent(path: &Path) -> Result<&Path, String> {
    let parent = path.parent().unwrap_or(Path::new("/"));
    told(DISK.make_folder(parent), || {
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
