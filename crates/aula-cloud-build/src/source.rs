//! The repository of a build: the files of its commit, and what the server reads of them.

use std::future::pending;
use std::io::{self, ErrorKind, Read as _};
use std::path::Path;
use std::time::Duration;

use aula_contract::{Finding, NarrationLanguage, aula_json};
use aula_diagnostic::plural;
use cap_std::ambient_authority;
use cap_std::fs::Dir;
use semver::Version;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use tokio::process::Command;
use url::Url;

use crate::group::Group;
use crate::steps::within;
use crate::{Commit, Failure, Say, Step, Work};

/// The most time of the checkout.
const TIME: Duration = Duration::from_secs(45);
/// The largest file that the server reads into its memory.
const LARGEST: u64 = 64 << 20;

/// Writes the files of `commit` in the new folder `repository`.
pub async fn checkout(
    commit: Commit<'_>,
    work: &Work,
    repository: &Path,
    say: Say<'_>,
) -> Result<(), Failure> {
    say(&format!("commit {} {}", commit.id, commit.subject));
    let folder = repository.to_owned();
    work.blocking(move || Ok(std::fs::create_dir(folder)?)).await?;
    let mut git = Command::from(commit.git);
    // The index of the bare repository stays as it is.
    git.env("GIT_INDEX_FILE", work.path().join("index"))
        .arg("--work-tree")
        .arg(repository)
        .args(["checkout", "--quiet", "--force", commit.id, "--", "."])
        .current_dir(repository);
    let ran =
        async { Ok(Group::start(&mut git, &[work]).await?.end(pending(), &mut |_| ()).await?) };
    let (status, error) = within(Step::GitCheckout, TIME, ran).await?;
    if status.success() {
        let folder = repository.to_owned();
        let count = work.blocking(move || Ok(files(&folder)?)).await?;
        say(&plural(count, "file", "files"));
        return Ok(());
    }
    Err(Failure::stopped(format!("git checkout of {} failed: {error}", commit.id)))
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

/// The text of the file `path`, which the repository must have, or the line that says why there is none.
fn needed(repository: &Path, path: &str) -> Result<String, String> {
    let text = text(repository, path).map_err(|error| format!("{path}: {error}"))?;
    text.ok_or_else(|| format!("the repository has no {path}"))
}

/// The JSON file `path` of the repository, or the line that says why there is none.
pub fn json<T: DeserializeOwned>(repository: &Path, path: &str) -> Result<T, String> {
    let text = needed(repository, path)?;
    serde_json::from_str(&text).map_err(|error| format!("{path}: {error}"))
}

/// The parts of the package.json of `@beff/aula-cli` that the server reads.
#[derive(Deserialize)]
struct Cli {
    version: String,
}

/// Fails when the install, with the web app at `app` and the language `expected`, does not build the repository.
pub fn check(app: &Url, expected: NarrationLanguage, repository: &Path) -> Result<(), Failure> {
    const FILE: &str = "aula.json";
    let text = needed(repository, FILE).map_err(Failure::failed)?;
    let config = aula_json::read(FILE, Some(&text)).map_err(|problem| {
        Failure::check(vec![Finding {
            message: problem.message,
            fix: problem.hint,
            rule: problem.code,
            file: Some(FILE.to_owned()),
            line: problem.location.map(|place| place.line),
            ..Finding::default()
        }])
    })?;
    if config.cloud.is_none() {
        let app = app.origin().ascii_serialization();
        return Err(Failure::failed(format!("aula.json has no cloud: set \"cloud\": \"{app}\"")));
    }
    if config.language == expected {
        return Ok(());
    }
    let (language, expected) = (config.language.tag(), expected.tag());
    Err(Failure::failed(format!(
        "the repository is in {language}: this install builds repositories in {expected}. Set \"language\": \"{expected}\" in aula.json"
    )))
}

/// The version of aula that the repository installed.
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
    Ok(cli.version)
}
