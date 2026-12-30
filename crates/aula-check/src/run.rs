//! The end of a check of videos, and the JSON of the commands.

use aula_diagnostic::Diagnostic;
use aula_diagnostic::report::error_lines;
use serde::Serialize;

use crate::model::{as_error, count, findings, notes};
use crate::text::{check_report, timeline_text};
use crate::types::{CheckEnd, CheckRun, CheckedVideo, VideoOutcome, WordNote};

/// `aula check --json`: the counts, and all the findings and the notes of the run.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CheckJson<'a> {
    /// The name of the project.
    name: &'a str,
    errors: usize,
    warnings: usize,
    findings: Vec<InVideo<'a, Diagnostic>>,
    notes: Vec<InVideo<'a, &'a WordNote>>,
}

/// A finding or a note, with the `localId` of its video. A finding of the project has none.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InVideo<'a, T> {
    #[serde(skip_serializing_if = "Option::is_none")]
    local_id: Option<&'a str>,
    #[serde(flatten)]
    of: T,
}

/// The synthetic model of a video that a failure stopped: it has no chapters.
fn findings_model(local_id: String, findings: Vec<Diagnostic>) -> CheckedVideo {
    let (errors, warnings) = count(&findings);
    CheckedVideo {
        local_id,
        title: String::new(),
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
    check_json(name, vec![], &[], findings)
}

/// The report of `run`, in the order of its videos, and whether the check passed.
#[must_use]
pub fn end(run: CheckRun) -> CheckEnd {
    let CheckRun { label, local_ids, types, videos, playlist, json, warnings_are_errors, site } =
        run;
    let strict = |findings: Vec<Diagnostic>| -> Vec<Diagnostic> {
        if warnings_are_errors { findings.into_iter().map(as_error).collect() } else { findings }
    };
    let (types, playlist) = (strict(types), strict(playlist));
    let mut ok = !types.iter().chain(&playlist).any(Diagnostic::is_error);
    let mut checked = Vec::new();
    for video in videos {
        checked.push(match video {
            VideoOutcome::Checked { model } => {
                ok &= model.errors == 0;
                *model
            }
            VideoOutcome::Failed { local_id, findings } => {
                ok = false;
                findings_model(local_id, strict(findings))
            }
        });
    }
    let lines = if json {
        vec![check_json(&label, types, &checked, playlist)]
    } else {
        check_report(&label, &local_ids, &types, &checked, &playlist, site)
    };
    CheckEnd { lines, ok }
}

/// `aula check --json` of `videos`, with the findings that no video has: `types` before those of the videos, and `project`
/// after them.
fn check_json(
    name: &str,
    types: Vec<Diagnostic>,
    videos: &[CheckedVideo],
    project: Vec<Diagnostic>,
) -> String {
    let of_videos = videos.iter().flat_map(|model| {
        let local_id = Some(model.local_id.as_str());
        findings(model).into_iter().map(move |of| InVideo { local_id, of })
    });
    let of_no_video = |of| InVideo { local_id: None, of };
    let types = types.into_iter().map(of_no_video);
    let findings: Vec<_> =
        types.chain(of_videos).chain(project.into_iter().map(of_no_video)).collect();
    let errors = findings.iter().filter(|one| one.of.is_error()).count();
    let notes = videos.iter().flat_map(|model| {
        let local_id = Some(model.local_id.as_str());
        notes(model).into_iter().map(move |of| InVideo { local_id, of })
    });
    json_text(&CheckJson {
        name,
        errors,
        warnings: findings.len() - errors,
        notes: notes.collect(),
        findings,
    })
}

/// The report of `aula timeline` of the video `model`, and whether it has no error. `types` are the findings of the types of
/// the command: they are first.
#[must_use]
pub fn timeline_end(mut model: CheckedVideo, types: Vec<Diagnostic>, json: bool) -> CheckEnd {
    let (errors, warnings) = count(&types);
    model.errors += errors;
    model.warnings += warnings;
    let mut lines = Vec::new();
    if json {
        model.findings.splice(0..0, types);
        lines.push(json_text(&model));
    } else {
        lines.extend(error_lines(&types));
        lines.push(timeline_text(&model));
    }
    CheckEnd { lines, ok: model.errors == 0 }
}

/// `value` as JSON.
fn json_text(value: &impl Serialize) -> String {
    serde_json::to_string_pretty(value).expect("the value is JSON")
}
