//! The link id of a video: the field `linkId` of its `AulaVideo`. The link of the published video on aula-cloud is
//! `/v/<link id>` ([ADR 66]).
//!
//! [ADR 66]: ../../docs/adr/66-the-link-of-a-video-is-in-its-code.md

use aula_diagnostic::{Diagnostic, Location};
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use serde::Deserialize;
use ts_rs::TS;

/// The random bytes of a link id.
pub type Random = [u8; 16];

/// The link id of the random bytes `random`: 22 characters of base64url.
pub fn link_id(random: Random) -> String {
    BASE64_URL_SAFE_NO_PAD.encode(random)
}

/// What the check of the link ids reads of a video.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LinkedVideo {
    /// Its id.
    pub id: String,
    /// Its link id, as its author wrote it.
    pub link_id: Option<String>,
    /// The place of its `AulaVideo` call. None: the reader does not know it.
    #[ts(type = "{ file: string, line: number, col: number } | null")]
    pub place: Option<Location>,
}

/// The problem of the link id of each video of a repository, in the order of `videos`: `None` for a good one. With
/// `cloud` (the field of `aula.json`), each video needs a link id. `random` gives new random bytes for a fix.
///
/// # Errors
///
/// `random` gives no bytes.
pub fn problems<E>(
    videos: &[LinkedVideo],
    cloud: bool,
    mut random: impl FnMut() -> Result<Random, E>,
) -> Result<Vec<Option<Diagnostic>>, E> {
    let problem = |(at, video): (usize, &LinkedVideo)| {
        let LinkedVideo { id, link_id: given, place } = video;
        let first = videos[..at].iter().find(|one| given.is_some() && one.link_id == *given);
        let (code, message, change, related) = match given {
            None if cloud => {
                let message = format!(
                    "the video {id} has no linkId: with cloud in aula.json, each video needs one for its link"
                );
                ("link-id-missing", message, "add this line to the AulaVideo", None)
            }
            None => return Ok(None),
            Some(given) if BASE64_URL_SAFE_NO_PAD.decode(given).map(|id| id.len()) != Ok(16) => {
                let message = format!(
                    "the linkId {given:?} of the video {id} has a wrong form: aula makes each linkId, 22 random characters"
                );
                ("link-id-invalid", message, "write this line in the AulaVideo", None)
            }
            Some(_) => {
                let Some(first) = first else { return Ok(None) };
                let message = format!(
                    "the videos {} and {id} have the same linkId: a link opens one video",
                    first.id
                );
                let change = "in the video that is the copy, write this line";
                ("link-id-duplicate", message, change, first.place.clone())
            }
        };
        let fix = format!("{change}: linkId: \"{}\",", link_id(random()?));
        let problem = Diagnostic::error(message).code(code).hint(fix).at_opt(place.clone());
        Ok(Some(match related {
            Some(place) => problem.related("the first video", place),
            None => problem,
        }))
    };
    videos.iter().enumerate().map(problem).collect()
}
