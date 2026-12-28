//! The end of a check of videos, and the JSON of the commands.

use aula_diagnostic::Diagnostic;
use serde::Serialize;

use crate::model::{as_error, count, findings, notes};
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

/// A finding or a note, with the id of its video, or the ids of the videos that it stopped. A finding of the project has
/// none.
#[derive(Serialize)]
struct InVideo<'a, T> {
    #[serde(skip_serializing_if = "Option::is_none")]
    video: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    videos: Option<&'a [String]>,
    #[serde(flatten)]
    of: T,
}

/// The model of one video, or of the videos that one error stopped.
pub(crate) struct Outcome {
    /// The ids of the videos. There is one or more.
    pub names: Vec<String>,
    pub model: CheckedVideo,
}

/// The synthetic model of a video that a failure stopped: it has no chapters.
fn findings_model(name: &str, findings: Vec<Diagnostic>) -> CheckedVideo {
    let (errors, warnings) = count(&findings);
    CheckedVideo {
        name: name.to_string(),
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
    check_json(name, &[], findings)
}

/// The report of `run`, in the order of its videos, and whether the check passed.
#[must_use]
pub fn end(run: CheckRun) -> CheckEnd {
    let CheckRun { label, videos, playlist, json, warnings_are_errors, site } = run;
    let strict = |findings: Vec<Diagnostic>| -> Vec<Diagnostic> {
        if warnings_are_errors { findings.into_iter().map(as_error).collect() } else { findings }
    };
    let playlist = strict(playlist);
    let mut ok = !playlist.iter().any(Diagnostic::is_error);
    let mut checked = Vec::new();
    for video in videos {
        checked.push(match video {
            VideoOutcome::Checked { model } => {
                ok &= model.errors == 0;
                Outcome { names: vec![model.name.clone()], model: *model }
            }
            VideoOutcome::Failed { names, findings } => {
                ok = false;
                let model = findings_model(&names[0], strict(findings));
                Outcome { names, model }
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
fn check_json(name: &str, videos: &[Outcome], project: Vec<Diagnostic>) -> String {
    let of_videos = videos.iter().flat_map(|Outcome { names, model }| {
        let (video, videos) = match &names[..] {
            [name] => (Some(name.as_str()), None),
            names => (None, Some(names)),
        };
        findings(model).into_iter().map(move |of| InVideo { video, videos, of })
    });
    let of_project = project.into_iter().map(|of| InVideo { video: None, videos: None, of });
    let findings: Vec<_> = of_videos.chain(of_project).collect();
    let errors = findings.iter().filter(|one| one.of.is_error()).count();
    let notes = videos.iter().flat_map(|Outcome { model, .. }| {
        let video = Some(model.name.as_str());
        notes(model).into_iter().map(move |of| InVideo { video, videos: None, of })
    });
    json_text(&CheckJson {
        name,
        errors,
        warnings: findings.len() - errors,
        open_moves: videos.iter().map(|one| one.model.open_moves).sum(),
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
