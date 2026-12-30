//! The link id of a video: its `linkId` in `aula.json`. The link of the published video on aula-cloud is
//! `/<org>/v/<link id>` ([ADR 66]).
//!
//! [ADR 66]: ../../docs/adr/66-the-link-of-a-video-is-in-aula-json.md

use std::collections::HashMap;

use aula_contract::aula_json::{AulaJson, DeclaredVideo};
use aula_diagnostic::{Diagnostic, Location};
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;

use crate::project::PartProblem;

/// The random bytes of a link id.
pub type Random = [u8; 16];

/// The link id of the random bytes `random`: 22 characters of base64url.
fn link_id(random: Random) -> String {
    BASE64_URL_SAFE_NO_PAD.encode(random)
}

/// How to give the video `local_id` a new link id, of the random bytes `random`.
pub fn fix(local_id: &str, random: Random) -> String {
    format!("write in the video {local_id} of aula.json: \"linkId\": \"{}\"", link_id(random))
}

/// The problem of each wrong link id of the videos of `json`. With `cloud`, each video needs one. `place` gives the place of
/// a value of the file, and `random` gives new random bytes for a fix.
pub fn problems(
    json: &AulaJson,
    place: impl Fn(&str) -> Location,
    mut random: impl FnMut() -> Random,
) -> Vec<PartProblem> {
    // The first video with each link id, and its path in the file.
    let mut seen: HashMap<&str, (&str, String)> = HashMap::new();
    let mut problems = Vec::new();
    for (_, DeclaredVideo { local_id, link_id: given, .. }, path) in json.videos() {
        let at = format!("{path}/linkId");
        let problem = match given.as_deref() {
            None if json.cloud.is_none() => continue,
            None => Diagnostic::error(format!(
                "the video {local_id} has no linkId: each video of a project of aula-cloud needs one for its link"
            ))
            .code("link-id-missing"),
            Some(given) if BASE64_URL_SAFE_NO_PAD.decode(given).map(|id| id.len()) != Ok(16) => {
                Diagnostic::error(format!(
                    "the linkId {given:?} of the video {local_id} has a wrong form: aula makes each linkId, 22 random characters"
                ))
                .code("link-id-invalid")
            }
            Some(given) => match seen.get(given) {
                None => {
                    seen.insert(given, (local_id, at));
                    continue;
                }
                Some((first, first_at)) => Diagnostic::error(format!(
                    "the videos {first} and {local_id} have the same linkId: a link opens one video"
                ))
                .code("link-id-duplicate")
                .related("the first video", place(first_at)),
            },
        };
        let problem = problem.at(place(&at)).hint(fix(local_id, random()));
        problems.push(PartProblem { part: at, problem });
    }
    problems
}
