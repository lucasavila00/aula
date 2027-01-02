//! The project of a build: the files of its commit, and what the server reads of them.

use std::io::{self, ErrorKind, Read as _};
use std::path::Path;
use std::time::Duration;

use aula_diagnostic::file_size;
use cap_std::ambient_authority;
use cap_std::fs::Dir;
use semver::Version;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use tokio::process::Command;

use crate::runner::group::Group;
use crate::runner::steps::within;
use crate::runner::{BuildFailure, Commit, Say, Step, Work};

/// The most time of the checkout.
const TIME: Duration = Duration::from_secs(45);
/// The largest file that the server reads into its memory.
const LARGEST: u64 = 64_000_000;

/// Writes the files of `commit` in the new folder `project`.
pub async fn checkout(
    commit: Commit<'_>,
    work: &Work,
    project: &Path,
    say: Say<'_>,
) -> Result<(), BuildFailure> {
    say(&format!("commit {} {}", commit.id, commit.subject));
    let folder = project.to_owned();
    work.blocking(move || Ok(std::fs::create_dir(folder)?)).await?;
    let mut git = Command::from(commit.git);
    // The index of the bare repository stays as it is.
    git.env("GIT_INDEX_FILE", work.path().join("index"))
        .arg("--work-tree")
        .arg(project)
        .args(["checkout", "--quiet", "--force", commit.id, "--", "."])
        .current_dir(project);
    let ran = async { Ok(Group::start(&mut git, &[work]).await?.end(&mut |_| ()).await?) };
    let (status, error) = within(Step::GitCheckout, TIME, ran).await?;
    if status.success() {
        let folder = project.to_owned();
        let count = work.blocking(move || Ok(files(&folder)?)).await?;
        say(&format!("Files: {count}"));
        return Ok(());
    }
    Err(BuildFailure::stopped(format!("git checkout of {} failed: {error}", commit.id)))
}

/// How many files `folder` has, with those of its folders.
fn files(folder: &Path) -> io::Result<usize> {
    let mut count = 0;
    for entry in std::fs::read_dir(folder)? {
        let entry = entry?;
        count += if entry.file_type()?.is_dir() { files(&entry.path())? } else { 1 };
    }
    Ok(count)
}

/// The text of the file `path` of the project: `None` when it is not there. A link that leaves the
/// project is an error, because the commit can have one to a file of the server.
pub fn text(project: &Path, path: &str) -> io::Result<Option<String>> {
    let folder = Dir::open_ambient_dir(project, ambient_authority())?;
    let file = match folder.open(path) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        file => file?,
    };
    let mut text = String::new();
    file.take(LARGEST + 1).read_to_string(&mut text)?;
    if text.len() as u64 > LARGEST {
        return Err(io::Error::other(format!("it has more than {}", file_size(LARGEST))));
    }
    Ok(Some(text))
}

/// The JSON file `path` of the project, or the line that says why there is none.
pub fn json<T: DeserializeOwned>(project: &Path, path: &str) -> Result<T, String> {
    let text = text(project, path).map_err(|error| format!("{path}: {error}"))?;
    let text = text.ok_or_else(|| format!("the project has no {path}"))?;
    serde_json::from_str(&text).map_err(|error| format!("{path}: {error}"))
}

/// The parts of the package.json of `@beff/aula-cli` that the server reads.
#[derive(Deserialize)]
struct Cli {
    version: String,
}

/// The version of aula that the project installed.
pub fn version(project: &Path) -> Result<String, BuildFailure> {
    const CLI: &str = "node_modules/@beff/aula-cli/package.json";
    let no_cli = "the project has no @beff/aula-cli: add it to package.json";
    let cli = json::<Cli>(project, CLI).map_err(|_| BuildFailure::failed(no_cli))?;
    // It is a part of a URL and of the name of a file.
    let exact = Version::parse(&cli.version).is_ok_and(|version| version.build.is_empty());
    if !exact {
        return Err(BuildFailure::failed(
            "the version of the installed @beff/aula-cli is not x.y.z: install @beff/aula-cli from npm again",
        ));
    }
    Ok(cli.version)
}
