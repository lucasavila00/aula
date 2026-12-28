//! The end of a check of videos, and the JSON of the commands.

use aula_diagnostic::{Diagnostic, Severity};
use serde::Serialize;

use crate::model::{as_error, findings, notes};
use crate::text::check_report;
use crate::types::{CheckEnd, CheckRun, CheckedVideo, VideoOutcome, WordNote};

/// `aula check --json`: the counts, and all the findings and the notes of the run.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CheckJson<'a> {
    /// The name of the project.
    name: &'a str,
    errors: usize,
    warnings: usize,
    open_moves: u32,
    findings: Vec<InVideo<'a, Diagnostic>>,
    notes: Vec<InVideo<'a, &'a WordNote>>,
}

/// A finding or a note, with the id of its video. A finding of the project has none.
#[derive(Serialize)]
struct InVideo<'a, T> {
    #[serde(skip_serializing_if = "Option::is_none")]
    video: Option<&'a str>,
    #[serde(flatten)]
    of: T,
}

/// The synthetic model of a video that a failure stopped: it has no chapters.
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

/// The JSON object of `aula check --json` for an error that stops the command.
#[must_use]
pub fn findings_json(name: &str, findings: Vec<Diagnostic>) -> String {
    check_json(name, &[], findings)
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
        vec![check_json(&label, &checked, playlist)]
    } else {
        check_report(&label, &checked, &playlist, site)
    };
    CheckEnd { lines, ok }
}

/// `aula check --json` of `videos`, with the findings `project` that no video has.
fn check_json(name: &str, videos: &[CheckedVideo], project: Vec<Diagnostic>) -> String {
    let of_videos = videos.iter().flat_map(|v| {
        findings(v).into_iter().map(|of| InVideo { video: Some(v.name.as_str()), of })
    });
    let findings: Vec<_> =
        of_videos.chain(project.into_iter().map(|of| InVideo { video: None, of })).collect();
    let errors = findings.iter().filter(|one| matches!(one.of.severity, Severity::Error)).count();
    let notes = videos
        .iter()
        .flat_map(|v| notes(v).into_iter().map(|of| InVideo { video: Some(v.name.as_str()), of }));
    json_text(&CheckJson {
        name,
        errors,
        warnings: findings.len() - errors,
        open_moves: videos.iter().map(|v| v.open_moves).sum(),
        notes: notes.collect(),
        findings,
    })
}

/// `aula timeline --json`: the model.
#[must_use]
pub fn timeline_json(v: &CheckedVideo) -> String {
    json_text(v)
}

/// `value` as JSON.
fn json_text(value: &impl Serialize) -> String {
    serde_json::to_string_pretty(value).expect("the value is JSON")
}
