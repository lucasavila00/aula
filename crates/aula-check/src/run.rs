//! The end of a check of videos, and the JSON of the commands.

use aula_diagnostic::{Diagnostic, Severity};
use serde::Serialize;

use crate::model::{as_error, findings, notes};
use crate::text::check_report;
use crate::types::{CheckEnd, CheckRun, CheckedVideo, VideoOutcome, WordNote};

/// `aula check --json`: the counts, and all the findings and the notes of a video.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CheckJson<'a> {
    name: &'a str,
    errors: u32,
    warnings: u32,
    open_moves: u32,
    findings: Vec<Diagnostic>,
    notes: Vec<&'a WordNote>,
}

/// The synthetic model of a check with no chapters (`aula check --json` of the playlist checks or
/// of a failure that stopped a video).
fn findings_model(name: &str, findings: Vec<Diagnostic>) -> CheckedVideo {
    let errors = findings.iter().filter(|d| matches!(d.severity, Severity::Error)).count() as u32;
    let warnings = findings.len() as u32 - errors;
    CheckedVideo {
        name: name.to_string(),
        title: String::new(),
        storyboard: String::new(),
        voice: String::new(),
        errors,
        warnings,
        open_moves: 0,
        findings,
        notes: vec![],
        chapters: vec![],
        video: None,
        length: None,
    }
}

/// The JSON object of a check with no chapters and `findings`, without its last newline.
fn findings_json(name: &str, findings: Vec<Diagnostic>) -> String {
    check_json(&findings_model(name, findings)).trim_end().to_string()
}

/// `aula check --json` for an error that stops the command: one JSON object with the findings
/// `findings` of the video `name`.
#[must_use]
pub fn check_error_json(name: &str, findings: Vec<Diagnostic>) -> String {
    findings_json(name, findings)
}

/// The report of `run`, in the order of its videos, and whether the check passed.
#[must_use]
pub fn end(run: CheckRun) -> CheckEnd {
    let CheckRun { label, videos, playlist, json, warnings_are_errors, site } = run;
    let is_error = |d: &Diagnostic| matches!(d.severity, Severity::Error);
    let strict = |findings: Vec<Diagnostic>| -> Vec<Diagnostic> {
        if warnings_are_errors { findings.into_iter().map(as_error).collect() } else { findings }
    };
    let playlist = strict(playlist);
    let mut ok = !playlist.iter().any(is_error);
    let mut checked = Vec::new();
    for video in videos {
        checked.push(match video {
            VideoOutcome::Checked { model } => {
                ok &= model.errors == 0;
                *model
            }
            VideoOutcome::Failed { name, findings } => {
                ok = false;
                findings_model(&name, strict(findings))
            }
        });
    }
    let lines = if json {
        let mut lines: Vec<String> =
            checked.iter().map(|v| check_json(v).trim_end().to_string()).collect();
        if !playlist.is_empty() {
            lines.push(findings_json(&label, playlist));
        }
        lines
    } else {
        let report = check_report(&label, &checked, &playlist, site);
        if report.is_empty() {
            vec![]
        } else {
            report.trim_end().split('\n').map(str::to_string).collect()
        }
    };
    CheckEnd { lines, ok }
}

/// `aula check --json`: the counts, the findings and the notes.
fn check_json(v: &CheckedVideo) -> String {
    json_text(&CheckJson {
        name: &v.name,
        errors: v.errors,
        warnings: v.warnings,
        open_moves: v.open_moves,
        findings: findings(v),
        notes: notes(v),
    })
}

/// `aula timeline --json`: the model.
#[must_use]
pub fn timeline_json(v: &CheckedVideo) -> String {
    json_text(v)
}

/// `value` as JSON, with a last newline.
pub(crate) fn json_text(value: &impl serde::Serialize) -> String {
    let text = serde_json::to_string_pretty(value).expect("the value is JSON");
    format!("{text}\n")
}
