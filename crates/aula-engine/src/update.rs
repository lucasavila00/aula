//! The update check of the CLI (#1755): the cache file of the latest version of `@beff/aula-cli`,
//! the 24 h rule, the version order and the notice text. The request to npm stays in TypeScript
//! (the network is a capability of the entry).

use aula_diagnostic as d;
use serde_json::Value;

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::CommandName;

/// The age of the cache file at which a run asks the registry again: 24 hours, in milliseconds.
const CHECK_EVERY: f64 = 24.0 * 60.0 * 60.0 * 1000.0;

/// The error of a cache file with no stable code.
fn failure(message: String) -> Diagnostic {
    crate::convert::diagnostic(&d::Diagnostic::error(message))
}

/// One kept check of the cache file: when the registry was asked and the version it gave.
struct Check {
    checked: f64,
    latest: String,
}

/// The cache file `file`, or nothing when it is missing or has the shape of another aula. A file
/// that is not JSON is the error `read <file> failed: <error>`.
fn kept(file: &str) -> Result<Option<Check>, Diagnostic> {
    let Some(bytes) = crate::files::read(file).map_err(failure)? else {
        return Ok(None);
    };
    let value: Value = serde_json::from_slice(&bytes)
        .map_err(|error| failure(format!("read {file} failed: {error}")))?;
    let Some(map) = value.as_object() else {
        return Ok(None);
    };
    let Some(checked) = map.get("checked").and_then(Value::as_f64) else {
        return Ok(None);
    };
    let Some(latest) = map.get("latest").and_then(Value::as_str) else {
        return Ok(None);
    };
    Ok(Some(Check { checked, latest: latest.to_string() }))
}

/// `text` as three numbers (`0.33.0`), or none for a version of another form.
fn version(text: &str) -> Option<[u64; 3]> {
    let part = |part: &str| -> Option<u64> {
        if part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()) {
            return None;
        }
        part.parse().ok()
    };
    let mut parts = text.split('.');
    let numbers = [part(parts.next()?)?, part(parts.next()?)?, part(parts.next()?)?];
    if parts.next().is_some() {
        return None;
    }
    Some(numbers)
}

/// True when `a` is a version higher than `b`: both are three numbers, compared as numbers. A
/// version of another form is never higher.
fn newer(a: &str, b: &str) -> bool {
    match (version(a), version(b)) {
        (Some(x), Some(y)) => x > y,
        _ => false,
    }
}

/// The notice of `file` for `command` and the running CLI `installed`, when the command prints
/// a notice and the file's latest version is higher.
pub(crate) fn notice(
    command: CommandName,
    file: &str,
    installed: &str,
) -> Result<Option<String>, Diagnostic> {
    // The commands that print the out-of-date notice (#1651).
    use CommandName::{Build, Check, Export, Preview, Timeline};
    if !matches!(command, Check | Timeline | Preview | Export | Build) {
        return Ok(None);
    }
    let Some(check) = kept(file)? else {
        return Ok(None);
    };
    if !newer(&check.latest, installed) {
        return Ok(None);
    }
    Ok(Some(format!(
        "aula {installed} is out of date: {} is the latest. Run {} and read the changelogs.",
        check.latest,
        aula_install::INSTALL_COMMAND
    )))
}

/// True when `file` is missing, has the shape of another aula, or was checked more than 24 hours
/// before `now`.
pub(crate) fn due(file: &str, now: f64) -> bool {
    match kept(file) {
        Ok(Some(check)) => now - check.checked >= CHECK_EVERY,
        _ => true,
    }
}

/// Writes `file` with the check at `now` and the version `latest`, as JSON and a newline.
pub(crate) fn keep_latest(file: &str, now: f64, latest: &str) -> Result<(), Diagnostic> {
    let latest = serde_json::to_string(latest).map_err(|error| failure(error.to_string()))?;
    let text = format!("{{\"checked\":{},\"latest\":{latest}}}\n", crate::js_number(now));
    crate::files::write_atomic(file, text.as_bytes()).map_err(failure)
}
