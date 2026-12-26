//! `host.checks`: the check of a project for the commands that are in JavaScript. JavaScript gives the arguments of a
//! function and gets its value as JSON. `Checks` of packages/aula-cli/src/capabilities.ts lists the functions.

use std::sync::Arc;

use aula_check::preview;
use aula_check::steps::{BuildCheck, LoadedVideo};
use aula_check::targets::{self, VideoRun};
use aula_check::types::{PreviewCheck, PreviewTiming};
use aula_diagnostic::Diagnostic;
use aula_stage::ChapterText;

use crate::chapters::start;
use crate::checking::{Start, Tell, load_findings};
use crate::host::{Args, Either, Return, Scope, json};
use crate::outside::{function, keep_function};
use crate::run::string;
use crate::site::{answer, arguments};
use crate::web::{method, throw_type};

/// Makes `host.checks`.
pub fn object<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let check = v8::Object::new(scope);
    method(scope, check, "runVideos", run_videos);
    method(scope, check, "project", project);
    method(scope, check, "export", export);
    method(scope, check, "findings", findings);
    method(scope, check, "previewTargets", preview_targets);
    method(scope, check, "previewJobs", preview_jobs);
    method(scope, check, "previewEnd", preview_end);
    check
}

/// `runVideos(run, videos)`: the ids of the videos of a command, or why it has none.
fn run_videos(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let input = arguments::<(VideoRun, Vec<String>)>(scope, &args, 2, "checks.runVideos");
    let Some((run, videos)) = input else { return };
    answer(scope, given, &Either::from(targets::run_videos(run, videos)));
}

/// `project(build, steps, line)`: a promise of the check of `aula build`. `steps` does a `ProjectStep`. `line` gets each line
/// of the check, and whether the line says only that the check goes on.
fn project<'s>(scope: Scope<'_, 's, '_>, args: Args<'s>, given: Return<'_>) {
    let Some(build) = json::<BuildCheck>(scope, &args, "checks.project") else { return };
    let functions = v8::Local::<v8::Function>::try_from(args.get(1))
        .and_then(|steps| Ok((steps, v8::Local::<v8::Function>::try_from(args.get(2))?)));
    let Ok((steps, line)) = functions else {
        return throw_type(
            scope,
            "checks.project: give the function of the steps and that of the lines",
        );
    };
    let line = keep_function(scope, line);
    let tell: Tell = Arc::new(move |scope, text, working| {
        let Some(line) = function(scope, line) else { return };
        let (nothing, text) = (v8::undefined(scope).into(), string(scope, text).into());
        // An error of it is one that no code caught.
        line.call(scope, nothing, &[text, v8::Boolean::new(scope, working).into()]);
    });
    let Some(check) = Start::new(scope, steps) else {
        return throw_type(scope, "checks.project: no project is open");
    };
    start(scope, given, move |first| {
        let (made, printed) = check.on(first, Some(tell)).of_build(build);
        (made.map(|made| (made, Vec::new())), printed)
    });
}

/// `export(id, loaded)`: a promise of the check of `aula export`.
fn export(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let input = arguments::<(String, LoadedVideo)>(scope, &args, 2, "checks.export");
    let Some((id, loaded)) = input else { return };
    let Some(check) = Start::new(scope, None) else {
        return throw_type(scope, "checks.export: no project is open");
    };
    start(scope, given, move |first| {
        let (made, printed) = check.on(first, None).of_export(&id, loaded);
        (made.map(|made| (made, Vec::new())), printed)
    });
}

/// `findings(problems)`: the problems of a project that does not load, as the metadata file of a build has them.
fn findings(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(problems) = json::<Vec<Diagnostic>>(scope, &args, "checks.findings") else { return };
    answer(scope, given, &load_findings(&problems));
}

/// `previewTargets(names, targets)`: what `aula preview` needs, or the error of a target.
fn preview_targets(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let input = arguments::<(Vec<String>, Vec<String>)>(scope, &args, 2, "checks.previewTargets");
    let Some((names, targets)) = input else { return };
    answer(scope, given, &Either::from(targets::preview_targets(&names, &targets)));
}

/// `previewJobs(names, targets, texts)`: the jobs of `aula preview`. `texts` has the text of each chapter, from 1.
fn preview_jobs(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (Vec<String>, Vec<String>, Vec<Option<ChapterText>>);
    let input = arguments::<Input>(scope, &args, 3, "checks.previewJobs");
    let Some((names, targets, texts)) = input else { return };
    let text = |chapter: u32| texts.get(chapter as usize - 1).cloned().flatten();
    answer(scope, given, &Either::from(targets::preview_jobs(&names, &targets, text)));
}

/// `previewEnd(checked, timing, written, thumbnail)`: the last lines of a preview, and whether it passed.
fn preview_end(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    type Input = (PreviewCheck, Vec<PreviewTiming>, Vec<String>, Option<String>);
    let input = arguments::<Input>(scope, &args, 4, "checks.previewEnd");
    let Some((checked, timing, written, thumbnail)) = input else { return };
    match preview::preview_end(checked, timing, written, thumbnail) {
        Ok(end) => answer(scope, given, &end),
        Err(error) => throw_type(scope, &format!("checks.previewEnd: {error}")),
    }
}
