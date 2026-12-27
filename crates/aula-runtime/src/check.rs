//! `host.checks`: the check of a project for the commands that are in JavaScript. JavaScript gives the arguments of a
//! function and gets its value as JSON. `Checks` of packages/aula-cli/src/capabilities.ts lists the functions.

use std::sync::Arc;

use aula_check::steps::{BuildCheck, BuildSave};
use aula_check::targets::{self, VideoRun};
use aula_diagnostic::Diagnostic;

use crate::chapters::start;
use crate::checking::{Start, Tell, load_findings};
use crate::host::{Args, Either, Return, Scope, json, settled};
use crate::outside::{function, keep_function};
use crate::run::string;
use crate::site::{answer, arguments};
use crate::web::{method, throw_type};

/// Makes `host.checks`.
pub fn object<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let check = v8::Object::new(scope);
    method(scope, check, "runVideos", run_videos);
    method(scope, check, "project", project);
    method(scope, check, "save", save);
    method(scope, check, "findings", findings);
    check
}

/// `runVideos(run, videos)`: the ids of the videos of a command, or why it has none.
fn run_videos(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let input = arguments::<(VideoRun, Vec<String>)>(scope, &args, 2, "checks.runVideos");
    let Some((run, videos)) = input else { return };
    answer(scope, given, &Either::from(targets::run_videos(run, videos)));
}

/// The check of the arguments 1 and 2 of the function `name`: the function of the steps, and the one that gets each line of
/// the progress and whether the line says only that the work goes on. `None`: V8 has the exception.
fn check_of<'s>(scope: Scope<'_, 's, '_>, args: &Args<'s>, name: &str) -> Option<(Start, Tell)> {
    let functions = v8::Local::<v8::Function>::try_from(args.get(1))
        .and_then(|steps| Ok((steps, v8::Local::<v8::Function>::try_from(args.get(2))?)));
    let Ok((steps, line)) = functions else {
        let message = format!("{name}: give the function of the steps and that of the lines");
        throw_type(scope, &message);
        return None;
    };
    let line = keep_function(scope, line);
    let tell: Tell = Arc::new(move |scope, text, working| {
        let Some(line) = function(scope, line) else { return };
        let (nothing, text) = (v8::undefined(scope).into(), string(scope, text).into());
        // An error of it is one that no code caught.
        line.call(scope, nothing, &[text, v8::Boolean::new(scope, working).into()]);
    });
    let check = Start::new(scope, steps);
    Some((settled(scope, check)?, tell))
}

/// `project(build, steps, line)`: a promise of the check of `aula build`. `steps` does a `ProjectStep`.
fn project<'s>(scope: Scope<'_, 's, '_>, args: Args<'s>, given: Return<'_>) {
    let Some(build) = json::<BuildCheck>(scope, &args, "checks.project") else { return };
    let Some((check, tell)) = check_of(scope, &args, "checks.project") else { return };
    start(scope, given, move |first| check.on(first, Some(tell)).of_build(build));
}

/// `save(build, steps, line)`: a promise of the saved files of `aula build`. `steps` does a `ProjectStep`.
fn save<'s>(scope: Scope<'_, 's, '_>, args: Args<'s>, given: Return<'_>) {
    let Some(build) = json::<BuildSave>(scope, &args, "checks.save") else { return };
    let Some((check, tell)) = check_of(scope, &args, "checks.save") else { return };
    start(scope, given, move |first| check.on(first, Some(tell)).save_build(&build));
}

/// `findings(problems)`: the problems of a project that does not load, as the metadata file of a build has them.
fn findings(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(problems) = json::<Vec<Diagnostic>>(scope, &args, "checks.findings") else { return };
    answer(scope, given, &load_findings(&problems));
}
