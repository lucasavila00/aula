//! The repository of a build: the files of its commit, and what the server reads of them.

use std::io::{self, ErrorKind, Read as _};
use std::path::Path;
use std::time::Duration;

use aula_contract::AulaProgram;
use cap_std::ambient_authority;
use cap_std::fs::Dir;
use semver::Version;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use tokio::process::Command;

use crate::steps::within;
use crate::{Commit, Failure, Install, Step};

/// The most time of the checkout.
const TIME: Duration = Duration::from_secs(45);
/// The largest file that the server reads into its memory.
const LARGEST: u64 = 64 << 20;

/// Writes the files of `commit` in the new folder `repository`.
pub async fn checkout(commit: Commit<'_>, work: &Path, repository: &Path) -> Result<(), Failure> {
    std::fs::create_dir(repository)?;
    let mut git = Command::new("/usr/bin/git");
    git.env_clear()
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        // The index of the bare repository stays as it is.
        .env("GIT_INDEX_FILE", work.join("index"))
        .arg("--git-dir")
        .arg(commit.repository)
        .arg("--work-tree")
        .arg(repository)
        .args(["checkout", "--quiet", "--force", commit.id, "--", "."])
        .current_dir(repository)
        .kill_on_drop(true);
    let ran = within(Step::GitCheckout, TIME, async { Ok(git.output().await?) }).await?;
    if ran.status.success() {
        return Ok(());
    }
    let error = String::from_utf8_lossy(&ran.stderr);
    Err(Failure::stopped(format!("git checkout of {} failed: {}", commit.id, error.trim())))
}

/// The text of the file `path` of the repository: `None` when it is not there. A link that leaves the
/// repository is an error, because the commit can have one to a file of the server.
pub fn text(repository: &Path, path: &str) -> io::Result<Option<String>> {
    let folder = Dir::open_ambient_dir(repository, ambient_authority())?;
    let file = match folder.open(path) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        file => file?,
    };
    let mut text = String::new();
    file.take(LARGEST + 1).read_to_string(&mut text)?;
    if text.len() as u64 > LARGEST {
        return Err(io::Error::other(format!("it has more than {} MB", LARGEST >> 20)));
    }
    Ok(Some(text))
}

/// The JSON file `path` of the repository, or the line that says why there is none.
pub fn json<T: DeserializeOwned>(repository: &Path, path: &str) -> Result<T, String> {
    let text = text(repository, path).map_err(|error| format!("{path}: {error}"))?;
    let text = text.ok_or_else(|| format!("the repository has no {path}"))?;
    serde_json::from_str(&text).map_err(|error| format!("{path}: {error}"))
}

/// The parts of the package.json of `@beff/aula-cli` that the server reads.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cli {
    version: String,
    aula_program: Option<AulaProgram>,
}

/// The parts of aula.json that the server reads.
#[derive(Deserialize)]
struct Config {
    cloud: Option<String>,
    language: Option<String>,
}

/// Fails when the install does not build the repository.
pub fn check(install: &Install, repository: &Path) -> Result<(), Failure> {
    let config: Config = json(repository, "aula.json").map_err(Failure::failed)?;
    if config.cloud.is_none() {
        let app = install.app.origin().ascii_serialization();
        return Err(Failure::failed(format!("aula.json has no cloud: set \"cloud\": \"{app}\"")));
    }
    let expected = &install.language;
    let problem = match config.language {
        Some(language) if language == *expected => return Ok(()),
        Some(language) => format!("the repository is in {language}"),
        None => "aula.json has no language".to_owned(),
    };
    Err(Failure::failed(format!(
        "{problem}: this install builds repositories in {expected}. Set \"language\": \"{expected}\" in aula.json"
    )))
}

/// The version of aula that the repository installed, when it has a program.
pub fn version(repository: &Path) -> Result<String, Failure> {
    const CLI: &str = "node_modules/@beff/aula-cli/package.json";
    let no_cli = "the repository has no @beff/aula-cli: add it to package.json";
    let cli = json::<Cli>(repository, CLI).map_err(|_| Failure::failed(no_cli))?;
    // It is a part of a URL and of the name of a file.
    let exact = Version::parse(&cli.version).is_ok_and(|version| version.build.is_empty());
    if !exact {
        return Err(Failure::failed(
            "the version of the installed @beff/aula-cli is not x.y.z: install @beff/aula-cli from npm again",
        ));
    }
    if cli.aula_program.is_none() {
        return Err(Failure::failed(format!(
            "aula {} has no program: update @beff/aula-cli to a version with one",
            cli.version
        )));
    }
    Ok(cli.version)
}
