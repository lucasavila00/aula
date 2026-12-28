//! What the code of a chapter gets of the file of an `embed`: its kind and its length, never its bytes.

use aula_contract::ClipKind;
use aula_diagnostic::Diagnostic;
use aula_media::Clip;
use serde::Serialize;

use crate::host::{Either, Failure};
use crate::project::Project;

/// The `ClipFile` of the engine.
#[derive(Serialize)]
pub struct ClipFile {
    kind: ClipKind,
    seconds: f64,
}

/// An error of a file, with no place: the caller has the line of the `embed`.
type Found<T> = Result<Either<Diagnostic, T>, Failure>;

/// The clip `id` of an `embed`, which has a picture of its own `with_image`.
pub fn clip(project: &Project, id: &str, with_image: bool) -> Found<ClipFile> {
    found(project, id, |name, clip| match clip {
        Clip::Image { .. } => Err(format!(
            "embed: {name:?} is a picture, and a picture goes with a sound: embed`note`(sound, {{ image: picture }})"
        )),
        Clip::Video { .. } if with_image => Err(format!(
            "embed: {name:?} is a video, which has its own picture: leave out {{ image }}"
        )),
        Clip::Video { seconds, .. } => Ok(ClipFile { kind: ClipKind::Video, seconds: *seconds }),
        Clip::Sound { seconds, .. } => Ok(ClipFile { kind: ClipKind::Sound, seconds: *seconds }),
    })
}

/// Whether the file `id` can be the picture of the sound of an `embed`.
pub fn clip_image(project: &Project, id: &str) -> Found<()> {
    found(project, id, |name, clip| match clip {
        Clip::Image { .. } => Ok(()),
        _ => Err(format!("embed: the image {name:?} is not a PNG or JPEG file")),
    })
}

/// What `of` gives for the name and the content of the file `id`. Its error is that of a wrong kind.
fn found<T>(
    project: &Project,
    id: &str,
    of: impl FnOnce(&str, &Clip) -> Result<T, String>,
) -> Found<T> {
    let name = project.name(id).unwrap_or_else(|| id.to_owned());
    let made = match project.graph.clip(&project.media(id)?)? {
        Err(problem) => Err((format!("embed: {name:?} {problem}"), "asset-file")),
        Ok(clip) => of(&name, &clip).map_err(|message| (message, "asset-kind")),
    };
    Ok(match made {
        Ok(right) => Either::Right { right },
        Err((message, code)) => Either::Left { left: Diagnostic::error(message).code(code) },
    })
}
