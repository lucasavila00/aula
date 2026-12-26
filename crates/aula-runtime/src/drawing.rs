//! `aula draw`: the picture of the object that the code on stdin gives. The code is a module of the project that is no
//! file. One isolate runs it: the function `drawing` of the program gives its scene, and all the other work is here.

use std::path::Path;

use aula_command::Command;
use aula_diagnostic::{Diagnostic, report};
use aula_render::Player;
use aula_site::paths::resolve;
use serde::Serialize;

use crate::host::{self, Failure, from_json, set, write_whole};
use crate::project;
use crate::run::{State, call, load, string};
use crate::web::contents;

/// What the program gets with the open project: the name of the module of the code, and its text.
#[derive(Serialize)]
struct Input<'a> {
    declared: &'a aula_site::repository::DeclaredRepository,
    code: Code<'a>,
}

#[derive(Serialize)]
struct Code<'a> {
    path: &'a str,
    text: &'a str,
}

/// A picture, or why there is none.
type Drawn = Result<Vec<u8>, Vec<Diagnostic>>;

/// The problem of an effect that failed.
fn failed(failure: Failure) -> Vec<Diagnostic> {
    vec![Diagnostic::error(failure.message).code("thrown")]
}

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
    let folder = resolve(&cwd, command.repository.as_deref().unwrap_or("."));
    let drawn = draw(scope, entry, command, &folder, &out)?;
    // The type errors are before the errors of the code.
    let state = State::of(scope);
    if !state.all_types_pass() {
        return Err(String::new());
    }
    let written =
        drawn.and_then(|png| write_whole(&*state.files, Path::new(&out), &png).map_err(failed));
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
    let code = State::of(scope).waits(|host| host.stdin());
    let code = match code {
        Ok(code) => code,
        Err(error) => return Ok(Err(failed(Failure::of_file(&error, "read stdin")))),
    };
    if code.trim().is_empty() {
        return Ok(Err(wrong_argument(
            "there is no code on stdin",
            "give the code of a module: aula draw scale.png < sketch.ts, or <<'EOF' and the lines of the code",
        )));
    }
    let exports = load(scope, entry)?;
    let project = match project::open(scope, folder, command.name, Some(code)) {
        Ok(Ok(project)) => project,
        Ok(Err(problems)) => return Ok(Err(problems)),
        Err(failure) => return Ok(Err(failed(failure))),
    };
    let (path, text) = project.loader.input().code.as_ref().ok_or("the project has the code")?;
    let input = Input { declared: &project.declared, code: Code { path, text } };
    let input = serde_json::to_string(&input).map_err(|error| error.to_string())?;
    let input = string(scope, &input);
    let input = v8::json::parse(scope, input).ok_or("the input is JSON")?;
    let host = v8::Object::new(scope);
    let project = project::object(scope, false);
    set(scope, host, "project", project.into());
    host::add_own(scope, host);
    let made = call(scope, exports, "drawing", &[input, host.into()])?;
    let scene = scene_of(scope, made).ok_or("drawing gives a scene or its problems")?;
    Ok(scene.and_then(|(bytes, pictures)| first_frame(bytes, &pictures).map_err(failed)))
}

/// The file of a scene, and its pictures by their names.
type Scene = (Vec<u8>, Vec<(String, Vec<u8>)>);

/// The `Either` of the diagnostics and a `SceneFile` (`aula-engine`).
fn scene_of(
    scope: &mut v8::PinScope<'_, '_>,
    made: v8::Local<'_, v8::Value>,
) -> Option<Result<Scene, Vec<Diagnostic>>> {
    let made = made.to_object(scope)?;
    let left = made.get(scope, string(scope, "left").into())?;
    if !left.is_undefined() {
        return from_json(scope, left, "drawing").map(Err);
    }
    let scene = made.get(scope, string(scope, "right").into())?.to_object(scope)?;
    let bytes = scene.get(scope, string(scope, "bytes").into())?;
    let all = scene.get(scope, string(scope, "pictures").into())?;
    let all = v8::Local::<v8::Array>::try_from(all).ok()?;
    let pictures: Option<Vec<_>> = (0..all.length())
        .map(|i| {
            let picture = all.get_index(scope, i)?.to_object(scope)?;
            let name = picture.get(scope, string(scope, "name").into())?;
            let bytes = picture.get(scope, string(scope, "bytes").into())?;
            Some((name.to_rust_string_lossy(scope), contents(bytes)?))
        })
        .collect();
    Some(Ok((contents(bytes)?, pictures?)))
}

/// The PNG file of the first frame of a scene.
fn first_frame(scene: Vec<u8>, pictures: &[(String, Vec<u8>)]) -> Result<Vec<u8>, Failure> {
    let mut player = Player::load(scene, |name| {
        let found = pictures.iter().find(|(picture, _)| picture == name);
        found
            .map(|(_, bytes)| bytes.clone())
            .ok_or_else(|| Failure::from(format!("the scene has no picture {name}")))
    })?;
    Ok(player.png(0))
}
