//! The plan of `aula install` (#1758): the lockfile of the package manager, the `package.json`,
//! the `.gitignore` and the `tsconfig.json` of a new folder, and the links of the skills of
//! `@beff/aula-method`. It reads through `Files` and writes nothing.
//!
//! It is a separate crate because the plan is logic, not I/O: the aula program (`crates/aula-cli`)
//! has the child process of the package manager and the changes of the files.

use aula_diagnostic::Diagnostic;

/// The command that installs and updates aula.
pub const INSTALL_COMMAND: &str = "npx -y @beff/aula-cli@latest install";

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

/// The `package.json` of a new folder. The package manager adds the dependencies. Without the type,
/// TypeScript reads each `.ts` file as CommonJS, and a lazy `import()` has the wrong type.
const PACKAGE_JSON: &str = "{\n  \"type\": \"module\"\n}\n";

/// The `.gitignore` of a new folder.
const GITIGNORE: &str = "node_modules/\n";

/// The `tsconfig.json` of a new folder, as `JSON.stringify(TSCONFIG, null, 2)` and a newline.
const TSCONFIG: &str = concat!(
    "{\n",
    "  \"compilerOptions\": {\n",
    "    \"module\": \"nodenext\",\n",
    "    \"target\": \"es2024\",\n",
    "    \"strict\": true,\n",
    "    \"noEmit\": true,\n",
    "    \"allowImportingTsExtensions\": true,\n",
    "    \"types\": [\n",
    "      \"node\"\n",
    "    ]\n",
    "  }\n",
    "}\n",
);

/// The code of an error of an install step.
const CODE: &str = "install-failed";

/// The kind of a path, of `Files` (lstat: a link is not followed).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PathKind {
    /// A regular file.
    File,
    /// A folder.
    Folder,
    /// A symbolic link.
    Link,
    /// No such path.
    Nothing,
}

/// The reads of the plan: the kind of a path and the entries of a
/// folder.
pub trait Files {
    /// The kind of `path` (lstat: a link is not followed).
    fn kind(&self, path: &str) -> Result<PathKind, String>;
    /// The names of the entries of `folder`, or none when there is no such folder.
    fn list(&self, folder: &str) -> Result<Option<Vec<String>>, String>;
}

/// A command of a package manager, in `cwd`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Run {
    /// The program to start.
    pub command: String,
    /// Its arguments.
    pub args: Vec<String>,
    /// Its working folder.
    pub cwd: String,
}

/// One change to the files or to a process.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Effect {
    /// Start `run`.
    Run(Run),
    /// Write `text` to `file`, after making its parent folder.
    Write(String, String),
    /// Remove `path` and, when it is a folder, what it holds.
    Remove(String),
    /// Write a relative link at `at` to `target`, after making the parent folder of `at`.
    Link(String, String),
}

/// An effect and the text that describes it from the folder of the install.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ShownEffect {
    /// The effect to apply.
    pub effect: Effect,
    /// The text of the effect: `link .claude/skills/x to node_modules/…/x`.
    pub text: String,
}

/// Effects to apply in order, the lines that a real run prints if every effect succeeds (one
/// `done: ...` for each effect) and the hint for the error when one of them fails.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Apply {
    /// The effects, in order.
    pub effects: Vec<ShownEffect>,
    /// What to do when an effect fails.
    pub hint: String,
    /// The lines of the step of a real run that succeeded: `done: <text>` for each effect.
    pub lines: Vec<String>,
}

/// The effect that failed in a step of a real install: its index in the effects and the reason.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ApplyFailure {
    /// The index of the effect that failed.
    pub effect: u32,
    /// Why it failed.
    pub reason: String,
}

/// The result of a step of a real install: the lines to print and the errors of the step.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StepResult {
    /// The lines to print.
    pub lines: Vec<String>,
    /// The error of each failed step, with its hint.
    pub failed: Vec<Diagnostic>,
}

/// A step that the plan cannot do before the steps above it are applied.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Wait {
    /// What the step does, for the dry run.
    pub does: String,
    /// The error of the step.
    pub failed: Diagnostic,
}

/// One step of the plan: the effects to apply, a refused link, a step after the packages, or
/// the lines of a dry run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum InstallStep {
    /// Effects to apply in order.
    Apply(Apply),
    /// A file or a folder of the person is at the path of a link.
    Refuse(Diagnostic),
    /// A step that needs the packages first.
    Wait(Wait),
    /// The lines that a dry run prints in place of the step.
    Lines(Vec<String>),
}

/// The steps that install the three aula packages at `version` in `folder`, and write
/// `package.json`, `.gitignore` and `tsconfig.json`, each when there is none. It writes nothing.
/// With `dry_run`, each step has its lines.
pub fn install_packages(
    files: &dyn Files,
    folder: &str,
    version: &str,
    dry_run: bool,
) -> Vec<InstallStep> {
    let manager = package_manager(files, folder);
    let verb = if manager == "npm" { "install" } else { "add" };
    let exact = match manager {
        "npm" | "pnpm" => "--save-exact",
        _ => "--exact",
    };
    let again = format!("fix it and run {INSTALL_COMMAND} again");
    let new_file = |name: &str, text: &str| {
        let file = join(&[folder, name]);
        (!exists(files, &file)).then(|| {
            applied(
                vec![shown(Effect::Write(file, text.to_string()), folder)],
                format!("ask the person to allow writes to {folder}"),
            )
        })
    };
    let mut steps = Vec::new();
    // Before the package manager, which makes a `package.json` with no type.
    steps.extend(new_file("package.json", PACKAGE_JSON));
    for args in [
        vec![
            verb.to_string(),
            exact.to_string(),
            format!("@beff/aula@{version}"),
            format!("@beff/aula-cli@{version}"),
            format!("@beff/aula-method@{version}"),
        ],
        vec![
            verb.to_string(),
            "-D".to_string(),
            "typescript".to_string(),
            "@types/node".to_string(),
        ],
    ] {
        let effect =
            Effect::Run(Run { command: manager.to_string(), args, cwd: folder.to_string() });
        steps.push(applied(vec![shown(effect, folder)], again.clone()));
    }
    steps.extend(new_file(".gitignore", GITIGNORE));
    steps.extend(new_file("tsconfig.json", TSCONFIG));
    dry_run_steps(steps, dry_run)
}

/// The steps that link each skill of `node_modules/@beff/aula-method/skills` in `folder` into
/// `.claude/skills` and `.agents/skills`. It reads the skills folder and each link path. Run it
/// after `install_packages`, when the packages are installed. With `dry_run`, each step has its
/// lines.
pub fn install_skills(files: &dyn Files, folder: &str, dry_run: bool) -> Vec<InstallStep> {
    let skills_path = join(&[folder, SKILLS]);
    let names = match files.list(&skills_path) {
        Ok(Some(names)) => names,
        Ok(None) => {
            let reason = format!("ENOENT: no such file or directory, scandir '{skills_path}'");
            return dry_run_steps(vec![wait_step(reason)], dry_run);
        }
        Err(reason) => return dry_run_steps(vec![wait_step(reason)], dry_run),
    };
    let skills: Vec<String> = names
        .into_iter()
        .filter(|name| {
            matches!(
                files.kind(&join(&[skills_path.as_str(), name.as_str()])),
                Ok(PathKind::Folder)
            )
        })
        .collect();
    let mut steps = Vec::new();
    for skill in skills {
        for skill_folder in SKILL_FOLDERS {
            let name = format!("{skill_folder}/{skill}");
            let at = join(&[folder, skill_folder, skill.as_str()]);
            let target = join(&[folder, SKILLS, skill.as_str()]);
            let link = shown(Effect::Link(at.clone(), target), folder);
            let hint = format!(
                "read the skill at {SKILLS}/{skill}/SKILL.md, or ask the person to allow writes to {skill_folder} and run {INSTALL_COMMAND} again"
            );
            match files.kind(&at) {
                Ok(PathKind::Folder) => steps.push(refused(&link.text, &name, "a folder")),
                Ok(PathKind::File) => steps.push(refused(&link.text, &name, "a file")),
                Ok(PathKind::Link) => {
                    steps.push(applied(vec![shown(Effect::Remove(at), folder), link], hint));
                }
                Ok(PathKind::Nothing) | Err(_) => steps.push(applied(vec![link], hint)),
            }
        }
    }
    dry_run_steps(steps, dry_run)
}

/// The steps of a dry run: each step has its lines, and a refused link stays a refusal.
fn dry_run_steps(steps: Vec<InstallStep>, dry_run: bool) -> Vec<InstallStep> {
    if !dry_run {
        return steps;
    }
    steps
        .into_iter()
        .map(|step| match step {
            InstallStep::Apply(apply) => InstallStep::Lines(
                apply.effects.iter().map(|effect| format!("would {}", effect.text)).collect(),
            ),
            InstallStep::Wait(wait) => {
                InstallStep::Lines(vec![format!("would {}, after the steps above", wait.does)])
            }
            other => other,
        })
        .collect()
}

/// The package manager of the first lockfile from `folder` upwards: npm when there is none.
fn package_manager(files: &dyn Files, folder: &str) -> &'static str {
    let mut dir = resolve(folder);
    loop {
        for (file, manager) in LOCKFILES {
            if exists(files, &join(&[dir.as_str(), file])) {
                return manager;
            }
        }
        let parent = dirname(&dir);
        if parent == dir {
            return "npm";
        }
        dir = parent;
    }
}

/// True when `path` is a file, a folder or a link (`existsSync` of Node, through `kind`).
fn exists(files: &dyn Files, path: &str) -> bool {
    matches!(files.kind(path), Ok(PathKind::File | PathKind::Folder | PathKind::Link))
}

/// The error of a step with its hint.
fn failure(message: String, hint: String) -> Diagnostic {
    Diagnostic::error(message).code(CODE).hint(hint)
}

/// The step that links each skill, after the packages.
fn wait_step(reason: String) -> InstallStep {
    InstallStep::Wait(Wait {
        does: format!("link each skill of {SKILLS} into {}", SKILL_FOLDERS.join(" and ")),
        failed: failure(
            format!("cannot read the skills in {SKILLS}: {reason}"),
            format!(
                "@beff/aula-method is not installed: fix the errors above and run {INSTALL_COMMAND} again"
            ),
        ),
    })
}

/// The step that refuses to replace `name`, of kind `kind`, with `text`.
fn refused(text: &str, name: &str, kind: &str) -> InstallStep {
    InstallStep::Refuse(failure(
        format!("cannot {text}: {name} is {kind}, not a link"),
        format!("remove or rename {name}, then run {INSTALL_COMMAND} again"),
    ))
}

/// A step that applies `effects` with `hint`, and its lines when every effect succeeds.
fn applied(effects: Vec<ShownEffect>, hint: String) -> InstallStep {
    let lines = effects.iter().map(|effect| format!("done: {}", effect.text)).collect();
    InstallStep::Apply(Apply { effects, hint, lines })
}

/// The result of the step `step` of a real install: its lines, and the error of the effect
/// `failure.effect` when the effect failed with `failure.reason` and no later effect ran.
pub fn step_result(step: &InstallStep, failure: Option<&ApplyFailure>) -> StepResult {
    match step {
        InstallStep::Lines(lines) => StepResult { lines: lines.clone(), failed: Vec::new() },
        InstallStep::Refuse(failed) => {
            StepResult { lines: Vec::new(), failed: vec![failed.clone()] }
        }
        InstallStep::Wait(wait) => {
            StepResult { lines: Vec::new(), failed: vec![wait.failed.clone()] }
        }
        InstallStep::Apply(apply) => match failure {
            None => StepResult { lines: apply.lines.clone(), failed: Vec::new() },
            Some(failure) => {
                let lines = apply.lines.iter().take(failure.effect as usize).cloned().collect();
                let effect = apply.effects.get(failure.effect as usize).map_or_else(
                    || format!("effect {}", failure.effect),
                    |effect| effect.text.clone(),
                );
                let message = format!("cannot {effect}: {}", failure.reason);
                let failed = Diagnostic::error(message).code(CODE).hint(apply.hint.clone());
                StepResult { lines, failed: vec![failed] }
            }
        },
    }
}

/// The reason of a `run` effect whose command is not on the PATH: `<command> is not on the PATH`.
pub fn run_missing(command: &str) -> String {
    format!("{command} is not on the PATH")
}

/// The reason of a `run` effect that could not start: `cannot run <command>: <message>`.
pub fn run_error(command: &str, message: &str) -> String {
    format!("cannot run {command}: {message}")
}

/// The reason of a `run` effect that stopped with exit code `code`: `it stopped with exit code
/// <code>`.
pub fn run_exit(code: u32) -> String {
    format!("it stopped with exit code {code}")
}

/// `effect` with its text, described from `folder`.
fn shown(effect: Effect, folder: &str) -> ShownEffect {
    let text = describe(&effect, folder);
    ShownEffect { effect, text }
}

/// The text of `effect`, with its paths from `folder`:
/// `link .claude/skills/x to node_modules/…/x`.
fn describe(effect: &Effect, folder: &str) -> String {
    match effect {
        Effect::Run(run) => {
            let where_ = if resolve(&run.cwd) == resolve(folder) {
                String::new()
            } else {
                format!(" in {}", relative(folder, &run.cwd))
            };
            let command = std::iter::once(run.command.as_str())
                .chain(run.args.iter().map(String::as_str))
                .collect::<Vec<_>>()
                .join(" ");
            format!("run {command}{where_}")
        }
        Effect::Write(file, _) => format!("write {}", relative(folder, file)),
        Effect::Remove(path) => format!("remove {}", relative(folder, path)),
        Effect::Link(at, target) => {
            format!("link {} to {}", relative(folder, at), relative(folder, target))
        }
    }
}

/// The path `parts` joined and normalized (`path.join` of Node, for absolute paths).
fn join(parts: &[&str]) -> String {
    resolve(&parts.join("/"))
}

/// `path` normalized (`path.resolve` of Node, for an absolute path; a relative path stays
/// relative).
fn resolve(path: &str) -> String {
    let absolute = path.starts_with('/');
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => match parts.last() {
                Some(last) if *last != ".." => {
                    parts.pop();
                }
                _ if !absolute => parts.push(".."),
                _ => {}
            },
            other => parts.push(other),
        }
    }
    if absolute {
        format!("/{}", parts.join("/"))
    } else if parts.is_empty() {
        ".".to_string()
    } else {
        parts.join("/")
    }
}

/// The parent folder of normalized `path` (`path.dirname` of Node).
fn dirname(path: &str) -> String {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        return if path.starts_with('/') { "/".to_string() } else { ".".to_string() };
    }
    match trimmed.rfind('/') {
        None => ".".to_string(),
        Some(0) => "/".to_string(),
        Some(at) => trimmed[..at].to_string(),
    }
}

/// `to` from `from` (`path.relative` of Node, with `/`).
fn relative(from: &str, to: &str) -> String {
    let from = resolve(from);
    let to = resolve(to);
    let from_parts: Vec<&str> = from.split('/').filter(|part| !part.is_empty()).collect();
    let to_parts: Vec<&str> = to.split('/').filter(|part| !part.is_empty()).collect();
    let mut common = 0;
    while common < from_parts.len()
        && common < to_parts.len()
        && from_parts[common] == to_parts[common]
    {
        common += 1;
    }
    let mut parts: Vec<&str> = vec![".."; from_parts.len() - common];
    parts.extend_from_slice(&to_parts[common..]);
    parts.join("/")
}
