//! `aula draw`: the picture of the object that the code on stdin gives. The code is a module of the project that is no
//! file. One isolate runs it: the function `drawing` of the program gives its scene, and all the other work is here.

use std::path::Path;

use aula_check::steps::ThumbnailDrawn;
use aula_command::Command;
use aula_diagnostic::{Diagnostic, report};
use aula_site::paths::resolve;
use serde::Serialize;

use crate::checking::problems;
use crate::draw::Scene;
use crate::host::{Failure, object, write_whole};
use crate::isolates::{Stepped, stepped};
use crate::project;
use crate::run::{State, call, load, string};

/// What the program gets with the open project: the name of the module of the code, and its text.
#[derive(Serialize)]
struct Input<'a> {
    project: &'a aula_site::project::RunProject,
    code: Code<'a>,
}

#[derive(Serialize)]
struct Code<'a> {
    path: &'a str,
    text: &'a str,
}

/// A picture, or why there is none.
type Drawn = Result<Vec<u8>, Vec<Diagnostic>>;

fn wrong_argument(message: &str, hint: &str) -> Vec<Diagnostic> {
    vec![Diagnostic::error(message).code("wrong-argument").hint(hint)]
}

/// Runs `command`: the exit code. `entry` is the module of the program.
pub fn run(
    scope: &mut v8::PinScope<'_, '_>,
    entry: &str,
    command: &Command,
) -> Result<i32, String> {
    let cwd = State::of(scope).host.env().cwd;
    let out = resolve(&cwd, command.positional.first().map_or("", String::as_str));
    let folder = resolve(&cwd, command.project.as_deref().unwrap_or("."));
    let drawn = draw(scope, entry, command, &folder, &out)?;
    // The type errors are before the errors of the code.
    let state = State::of(scope);
    if !state.types_pass() {
        return Err(String::new());
    }
    let written =
        drawn.and_then(|png| write_whole(&*state.files, Path::new(&out), &png).map_err(problems));
    let (code, text, message) = match written {
        Ok(()) => (0, format!("{out}\n"), false),
        Err(problems) => (1, report::text(&problems), true),
    };
    state.say(&text, message).map_err(|failure| failure.message)?;
    Ok(code)
}

/// The picture for the file `out`, of the code on stdin in the project `folder`.
fn draw(
    scope: &mut v8::PinScope<'_, '_>,
    entry: &str,
    command: &Command,
    folder: &str,
    out: &str,
) -> Result<Drawn, String> {
    if !out.ends_with(".png") {
        let hint = format!("the path is {out}");
        return Ok(Err(wrong_argument("the picture path must end with .png", &hint)));
    }
    let text = State::of(scope).waits(|host| host.stdin());
    let text = match text {
        Ok(text) => text,
        Err(error) => return Ok(Err(problems(Failure::of_file(&error, "read stdin")))),
    };
    if text.trim().is_empty() {
        return Ok(Err(wrong_argument(
            "there is no code on stdin",
            "give the code of a module: aula draw scale.png < sketch.ts, or <<'EOF' and the lines of the code",
        )));
    }
    let exports = load(scope, entry)?;
    let project = match project::open(scope, folder, command, Some(text.clone())) {
        Ok(Ok(project)) => project,
        Ok(Err(problems)) => return Ok(Err(problems)),
        Err(failure) => return Ok(Err(problems(failure))),
    };
    let path = project.start.last().ok_or("the project has the code")?.as_str();
    let input = Input { project: &project.run, code: Code { path, text: &text } };
    let input = serde_json::to_string(&input).map_err(|error| error.to_string())?;
    let input = string(scope, &input);
    let input = v8::json::parse(scope, input).ok_or("the input is JSON")?;
    let host = object(scope).into();
    let made = call(scope, exports, "drawing", &[input, host])?;
    let Stepped { value, bytes, .. } = stepped(scope, made)?;
    let ThumbnailDrawn { diagnostics, pictures } =
        serde_json::from_slice(&value).map_err(|error| error.to_string())?;
    let scene = Scene::of(bytes, pictures).ok_or(diagnostics);
    Ok(scene.and_then(|scene| scene.first_frame().map_err(problems)))
}
