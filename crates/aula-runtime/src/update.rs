//! The version of aula in a repository, before a command runs: the aula packages have the version of this program
//! ([ADR 15](../../docs/adr/15-one-version-of-aula.md)), and npm has no later one. The latest version is kept in the
//! `node_modules` of the repository for one day.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use aula_contract::INSTALL_COMMAND;
use aula_diagnostic::Diagnostic;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::Files;
use crate::host::{Args, Return, Scope, look, text, write_whole};
use crate::network::Request;
use crate::outside;
use crate::run::State;
use crate::site::answer;

/// The answer of npm for the latest version of aula.
const LATEST: &str = "https://registry.npmjs.org/@beff/aula-cli/latest";

/// The age at which a kept version is asked again: 24 hours, in milliseconds.
const DAY: f64 = 24.0 * 60.0 * 60.0 * 1000.0;

/// The file that keeps the latest version.
#[derive(Serialize, Deserialize)]
struct Kept {
    /// When npm gave it, in milliseconds since 1970.
    checked: f64,
    latest: String,
}

fn is_there(files: &dyn Files, path: &Path) -> bool {
    matches!(look(files, path, true), Ok(Some(_)))
}

/// The first `node_modules/@beff` folder from `repository` upwards.
fn packages(files: &dyn Files, repository: &Path) -> Option<PathBuf> {
    let folders = repository.ancestors().map(|folder| folder.join("node_modules/@beff"));
    folders.into_iter().find(|folder| is_there(files, folder))
}

/// The version of the package `folder`. `None`: it is not there, or its `package.json` has none.
fn version_of(files: &dyn Files, folder: &Path) -> Result<Option<String>, Diagnostic> {
    let file = folder.join("package.json");
    let failed = |why: String| Diagnostic::error(format!("read {} failed: {why}", file.display()));
    match files.read(&file) {
        Ok(json) => {
            let json: Value =
                serde_json::from_slice(&json).map_err(|error| failed(error.to_string()))?;
            Ok(json["version"].as_str().map(str::to_owned))
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(failed(error.to_string())),
    }
}

/// The error of packages in `folder` with another version than `own`. A package that is not there is not compared.
fn one_version(files: &dyn Files, folder: &Path, own: &str) -> Result<(), Diagnostic> {
    let aula = version_of(files, &folder.join("aula"))?;
    let method = version_of(files, &folder.join("aula-method"))?;
    if [&aula, &method].into_iter().flatten().all(|version| version == own) {
        return Ok(());
    }
    let named = |version: Option<String>| version.unwrap_or_else(|| "not installed".to_owned());
    Err(Diagnostic::error(format!(
        "the aula packages have different versions: @beff/aula {}, @beff/aula-cli {own}, @beff/aula-method {}",
        named(aula),
        named(method),
    ))
    .code("version-mismatch")
    .hint(format!("run {INSTALL_COMMAND}")))
}

/// The file that keeps the latest version, next to the packages in `folder`. `None`: aula is not installed there. The
/// `@beff/aula` of a source checkout of aula is a link out of `node_modules`.
fn kept_file(files: &dyn Files, folder: &Path) -> Option<PathBuf> {
    let aula = files.real(&folder.join("aula")).ok()?;
    let installed = aula.components().any(|part| part.as_os_str() == "node_modules");
    installed.then(|| folder.with_file_name(".cache").join("aula/update.json"))
}

/// The three numbers of the version `text`. `None`: it has another form.
fn numbers(text: &str) -> Option<[u64; 3]> {
    let digits = |part: &str| part.bytes().all(|byte| byte.is_ascii_digit());
    let parts: Option<Vec<u64>> =
        text.split('.').map(|part| part.parse().ok().filter(|_| digits(part))).collect();
    parts?.try_into().ok()
}

/// The notice that this program, of the version `own`, is older than `latest`.
fn notice(own: &str, latest: &str) -> Option<String> {
    // A version of another form is that of a checkout, and gets no notice.
    (numbers(own)? < numbers(latest)?).then(|| {
        format!(
            "aula {own} is out of date: {latest} is the latest. Run {INSTALL_COMMAND} and read the changelogs."
        )
    })
}

/// The version in the answer of npm.
fn latest_of(answer: &[u8]) -> Option<String> {
    #[derive(Deserialize)]
    struct Answer {
        version: String,
    }
    serde_json::from_slice(answer).ok().map(|Answer { version }| version)
}

/// Asks npm for the latest version, and keeps it in `file`. The command does not wait for it: an error, and the end of the
/// command, keep nothing.
fn ask(scope: Scope<'_, '_, '_>, file: PathBuf, now: f64) {
    let files = Arc::clone(&State::of(scope).files);
    outside::start(scope, async move |client, going| {
        let request = Request {
            url: LATEST.to_owned(),
            method: "GET".to_owned(),
            headers: Vec::new(),
            body: None,
        };
        let Ok(answer) = client.fetch(request).await else { return };
        let latest = latest_of(&answer.body).filter(|_| answer.status == 200);
        let Some(latest) = latest else { return };
        let Ok(json) = serde_json::to_string(&Kept { checked: now, latest }) else { return };
        going.hold(|| write_whole(&*files, &file, format!("{json}\n").as_bytes()));
    });
}

/// `checkVersion(command, repository)`: the error of a repository whose aula packages have another version than this
/// program, or null. When npm has a later version, the run of a command that a person reads ends with a notice.
pub fn check_version(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let (Some(command), Some(repository)) = (text(scope, &args, 0), text(scope, &args, 1)) else {
        return;
    };
    let State { files, version, .. } = State::of(scope);
    let (files, own) = (Arc::clone(files), Arc::clone(version));
    let Some(folder) = packages(&*files, Path::new(&repository)) else {
        return answer(scope, given, &None::<Diagnostic>);
    };
    let file = kept_file(&*files, &folder);
    let kept: Option<Kept> = file
        .as_ref()
        .and_then(|file| files.read(file).ok())
        .and_then(|json| serde_json::from_slice(&json).ok());
    if matches!(&*command, "check" | "timeline" | "preview" | "export" | "build") {
        State::of(scope).notice = kept.as_ref().and_then(|kept| notice(&own, &kept.latest));
    }
    let checked = one_version(&*files, &folder, &own);
    if let (Ok(()), Some(file)) = (&checked, file) {
        let now = SystemTime::UNIX_EPOCH.elapsed().unwrap_or_default().as_secs_f64() * 1000.0;
        let now = now.floor();
        if kept.is_none_or(|kept| now - kept.checked >= DAY) {
            ask(scope, file, now);
        }
    }
    answer(scope, given, &checked.err());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_later_version_is_a_higher_number() {
        assert!(notice("0.9.0", "0.35.0").unwrap().contains("0.35.0 is the latest"));
        for own in ["0.35.0", "0.36.0", "0.0.0-dev", "0.+1.0"] {
            assert_eq!(notice(own, "0.35.0"), None);
        }
    }
}
