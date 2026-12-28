//! What the code of a chapter gets of the file of an `embed`: its kind and its length, never its bytes.

use aula_contract::ClipKind;
use aula_diagnostic::Diagnostic;
use aula_media::Clip;
use serde::Serialize;

use crate::host::Either;

/// The `ClipFile` of the engine.
#[derive(Serialize)]
pub struct ClipFile {
    kind: ClipKind,
    seconds: f64,
}

/// What the clip `name` of an `embed` is, from what `probe_clip` found. The `embed` has a picture of its own `with_image`. An
/// error has no place: the caller has the line of the `embed`.
pub fn clip(
    name: &str,
    probed: Result<Clip, String>,
    with_image: bool,
) -> Either<Diagnostic, ClipFile> {
    found(name, probed, |clip| match clip {
        Clip::Image { .. } => Err(format!(
            "embed: {name:?} is a picture, and a picture goes with a sound: embed`note`(sound, {{ image: picture }})"
        )),
        Clip::Video { .. } if with_image => Err(format!(
            "embed: {name:?} is a video, which has its own picture: leave out {{ image }}"
        )),
        Clip::Video { seconds, .. } => Ok(ClipFile { kind: ClipKind::Video, seconds }),
        Clip::Sound { seconds, .. } => Ok(ClipFile { kind: ClipKind::Sound, seconds }),
    })
}

/// Whether the file `name` can be the picture of the sound of an `embed`.
pub fn clip_image(name: &str, probed: Result<Clip, String>) -> Either<Diagnostic, ()> {
    found(name, probed, |clip| match clip {
        Clip::Image { .. } => Ok(()),
        _ => Err(format!("embed: the image {name:?} is not a PNG or JPEG file")),
    })
}

/// What `of` gives for the file `name`. Its error is that of a wrong kind.
fn found<T>(
    name: &str,
    probed: Result<Clip, String>,
    of: impl FnOnce(Clip) -> Result<T, String>,
) -> Either<Diagnostic, T> {
    let made = match probed {
        Err(problem) => Err((format!("embed: {name:?} {problem}"), "asset-file")),
        Ok(clip) => of(clip).map_err(|message| (message, "asset-kind")),
    };
    Either::from(made.map_err(|(message, code)| Diagnostic::error(message).code(code)))
}
