//! The repository: what git, cargo and pnpm say about it, and the files of the pairs.
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process::Command;

use repolice_core::{Config, Package, Pair, Workspace};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

const RULES: &str = "repolice/rules";
/// The folder that only the role "suspect" writes.
pub const SUSPICIONS: &str = "repolice/suspicions";
/// The folder that only the role "review" writes.
pub const OUTCOMES: &str = "repolice/outcomes";

/// A git repository with a `repolice.json`.
pub struct Repo {
    root: PathBuf,
    packages: Vec<Package>,
}

/// The answer of `cargo metadata`, only what repolice reads.
#[derive(Deserialize)]
struct CargoMetadata {
    packages: Vec<CargoPackage>,
}

#[derive(Deserialize)]
struct CargoPackage {
    manifest_path: PathBuf,
}

/// A line of `pnpm list`, only what repolice reads.
#[derive(Deserialize)]
struct PnpmPackage {
    path: PathBuf,
}

impl Repo {
    /// The repository of the current folder.
    pub fn open() -> Result<Self, String> {
        let root = PathBuf::from(
            run(Path::new("."), "git", &["rev-parse", "--show-toplevel"])?.trim_end(),
        );
        let config = fs::read_to_string(root.join("repolice.json")).map_err(|error| {
            format!("Cannot read repolice.json at the root of the repository: {error}.")
        })?;
        let config = Config::parse(&config)?;
        let mut members = Vec::new();
        for workspace in &config.workspaces {
            members.extend(workspace_members(&root, *workspace)?);
        }
        Ok(Self { packages: config.packages(members)?, root })
    }

    /// Each pair, in the order of the packages and then of the rules.
    pub fn pairs(&self) -> Result<Vec<Pair>, String> {
        let files = self.git(&["ls-tree", "-z", "--name-only", &format!("HEAD:{RULES}")])?;
        let mut rules = Vec::new();
        for file in files.split_terminator('\0') {
            let rule = file
                .strip_suffix(".md")
                .ok_or(format!("{RULES}/{file} is not a rule: a rule is a .md file."))?;
            rules.push(rule);
        }
        let of_package = |package: &Package| {
            let pairs = rules
                .iter()
                .map(|rule| Pair { package: package.clone(), rule: (*rule).to_owned() });
            pairs.collect::<Vec<_>>()
        };
        Ok(self.packages.iter().flat_map(of_package).collect())
    }

    /// Stops when the rules or the packages are not as in the last commit: the hashes are those of git.
    pub fn check_committed(&self) -> Result<(), String> {
        let mut args = vec!["status", "--porcelain", "--", RULES];
        args.extend(self.packages.iter().map(|package| package.0.as_str()));
        match self.git(&args)?.trim_end() {
            "" => Ok(()),
            changes => Err(format!(
                "The rules or the packages have changes. Commit them first:\n{changes}"
            )),
        }
    }

    /// The hash that git has for a path of the last commit.
    pub fn hash(&self, path: &str) -> Result<String, String> {
        Ok(self.git(&["rev-parse", "--verify", &format!("HEAD:{path}")])?.trim_end().to_owned())
    }

    /// The text of a file of the last commit.
    pub fn text(&self, path: &str) -> Result<String, String> {
        self.git(&["cat-file", "blob", &format!("HEAD:{path}")])
    }

    /// The file of the pair in `folder`, if it has one.
    pub fn read<T: DeserializeOwned>(
        &self,
        folder: &str,
        pair: &Pair,
    ) -> Result<Option<T>, String> {
        let path = file_path(folder, pair);
        match fs::read_to_string(self.root.join(&path)) {
            Ok(text) => serde_json::from_str(&text)
                .map(Some)
                .map_err(|error| format!("{path} is wrong: {error}.")),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
            Err(error) => Err(format!("Cannot read {path}: {error}.")),
        }
    }

    /// Writes the file of the pair in `folder`. The rename makes the new file complete at each moment.
    pub fn save<T: Serialize>(&self, folder: &str, pair: &Pair, content: &T) -> Result<(), String> {
        let text = serde_json::to_string_pretty(content)
            .expect("texts and numbers are always JSON")
            + "\n";
        let path = self.root.join(file_path(folder, pair));
        let new = path.with_extension("new");
        fs::create_dir_all(path.parent().expect("the path has a folder"))
            .and_then(|()| fs::write(&new, text))
            .and_then(|()| fs::rename(&new, &path))
            .map_err(|error| format!("Cannot write {}: {error}.", path.display()))
    }

    /// Deletes the files in `folder` of the pairs that are not in `pairs`, and gives their paths.
    pub fn delete_old(&self, folder: &str, pairs: &[Pair]) -> Result<Vec<String>, String> {
        let current: Vec<String> = pairs.iter().map(|pair| file_path(folder, pair)).collect();
        let files = self.git(&["ls-files", "-z", "--cached", "--others", "--", folder])?;
        let mut deleted = Vec::new();
        for file in
            files.split_terminator('\0').filter(|file| !current.iter().any(|path| path == file))
        {
            match fs::remove_file(self.root.join(file)) {
                Ok(()) => deleted.push(file.to_owned()),
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) => return Err(format!("Cannot delete {file}: {error}.")),
            }
        }
        Ok(deleted)
    }

    fn git(&self, args: &[&str]) -> Result<String, String> {
        run(&self.root, "git", args)
    }
}

/// The path of the file of a rule.
pub fn rule_path(pair: &Pair) -> String {
    format!("{RULES}/{}.md", pair.rule)
}

fn file_path(folder: &str, pair: &Pair) -> String {
    format!("{folder}/{pair}.json")
}

/// The members of a workspace, as its own tool gives them. The package of the root is not one of them.
fn workspace_members(root: &Path, workspace: Workspace) -> Result<Vec<Package>, String> {
    let (manifest, folders) = match workspace {
        Workspace::Cargo => ("Cargo.toml", cargo_members(root)?),
        Workspace::Pnpm => ("package.json", pnpm_members(root)?),
    };
    let mut members = Vec::new();
    for folder in folders.iter().filter(|folder| *folder != root) {
        let path = folder.strip_prefix(root).ok().and_then(Path::to_str);
        let path = path.ok_or(format!(
            "The workspace member {} is not in the repository.",
            folder.display()
        ))?;
        members.push(Package(path.to_owned()));
    }
    if members.is_empty() {
        Err(format!("{manifest} has no workspace member."))
    } else {
        Ok(members)
    }
}

fn cargo_members(root: &Path) -> Result<Vec<PathBuf>, String> {
    let args = ["metadata", "--no-deps", "--format-version", "1", "--manifest-path", "Cargo.toml"];
    let metadata: CargoMetadata = serde_json::from_str(&run(root, "cargo", &args)?)
        .map_err(|error| format!("Cannot read the answer of cargo metadata: {error}."))?;
    let folder = |package: &CargoPackage| package.manifest_path.parent().map(Path::to_owned);
    Ok(metadata.packages.iter().filter_map(folder).collect())
}

fn pnpm_members(root: &Path) -> Result<Vec<PathBuf>, String> {
    if !root.join("package.json").exists() {
        return Err(
            "repolice.json names package.json, but the root of the repository has no such file."
                .to_owned(),
        );
    }
    let packages: Vec<PnpmPackage> =
        serde_json::from_str(&run(root, "pnpm", &["list", "-r", "--depth", "-1", "--json"])?)
            .map_err(|error| format!("Cannot read the answer of pnpm list: {error}."))?;
    Ok(packages.into_iter().map(|package| package.path).collect())
}

/// What a program prints. When it fails, the error has its output.
fn run(folder: &Path, program: &str, args: &[&str]) -> Result<String, String> {
    let output = Command::new(program)
        .args(args)
        .current_dir(folder)
        .output()
        .map_err(|error| format!("Cannot start {program}: {error}."))?;
    let printed = String::from_utf8_lossy(&output.stdout).into_owned();
    if output.status.success() {
        return Ok(printed);
    }
    let errors = String::from_utf8_lossy(&output.stderr);
    Err(format!("{program} {} failed:\n{printed}{errors}", args.join(" ")).trim_end().to_owned())
}
