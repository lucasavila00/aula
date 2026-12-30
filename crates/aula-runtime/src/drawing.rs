//! `aula draw`: the picture of the `AulaDrawing` that the code on stdin gives. The code is a module of the project that is
//! no file. One isolate runs it: the function `drawing` of the program gives its scene, and all the other work is here.

use std::path::Path;

use aula_check::project_rules::paths::resolve;
use aula_check::steps::DrawingAnswer;
use aula_diagnostic::{Diagnostic, report};
use serde::Serialize;

use crate::checking::problems;
use crate::command::Command;
use crate::draw::Scene;
use crate::host::{Failure, object, write_whole};
use crate::isolates::{Stepped, stepped};
use crate::project;
use crate::run::{State, call, load, string};

/// What the program gets: `DrawInput` of `aula-project`.
#[derive(Serialize)]
struct Input<'a> {
    project: &'a aula_check::project_rules::project::RunProject,
    /// The name of the module of the code.
    file: &'a str,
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
    let drawn = draw(scope, entry, command, &folder, &out);
    let state = State::of(scope);
    let mut found = state.types()?;
    let written = drawn.map(|drawn| {
        drawn.and_then(|png| write_whole(&*state.files, Path::new(&out), &png).map_err(problems))
    });
    let made = match written {
        Ok(Ok(())) => Ok(format!("{out}\n")),
        Ok(Err(problems)) => {
            found.extend(problems);
            Ok(String::new())
        }
        Err(error) => Err(error),
    };
    // The type errors are above the error of the code.
    let failed = |failure: Failure| failure.message;
    state.say(&report::text(&found), true).map_err(failed)?;
    state.say(&made?, false).map_err(failed)?;
    Ok(i32::from(found.iter().any(Diagnostic::is_error)))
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
    let project = match project::open(scope, folder, command, Some(text)) {
        Ok(Ok(project)) => project,
        Ok(Err(problems)) => return Ok(Err(problems)),
        Err(failure) => return Ok(Err(problems(failure))),
    };
    let file = project.start.last().ok_or("the project has the code")?.as_str();
    let input = Input { project: &project.run, file };
    let input = serde_json::to_string(&input).map_err(|error| error.to_string())?;
    let input = string(scope, &input);
    let input = v8::json::parse(scope, input).ok_or("the input is JSON")?;
    let host = object(scope).into();
    let made = call(scope, exports, "drawing", &[input, host])?;
    let Stepped { value, bytes, .. } = stepped(scope, made)?;
    let DrawingAnswer { diagnostics, pictures } =
        serde_json::from_slice(&value).map_err(|error| error.to_string())?;
    let scene = Scene::of(bytes, pictures).ok_or(diagnostics);
    Ok(scene.and_then(|scene| scene.first_frame().map_err(problems)))
}
