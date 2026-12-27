//! The result file of `aula build-cloud` (`docs/contracts/build-play.md`). The project gives its ids and its texts, so the ids
//! are checked before the server uses them.

use std::fmt;
use std::mem;
use std::path::{Component, Path};

use aula_contract::{BUILD_JSON, BuildEnd, BuildJson, BuiltSite, CONTRACT, Finding};
use serde_json::Value;

use crate::{Failure, Step, StepTime};

/// The result file, as the program wrote it.
pub struct Read(BuildJson);

impl Read {
    /// The failure of a result file that is not one.
    pub fn none(why: impl fmt::Display) -> Failure {
        Failure::failed(format!("aula build-cloud wrote no {BUILD_JSON} of the contract: {why}"))
    }

    pub fn parse(text: &[u8]) -> Result<Self, Failure> {
        let value: Value = serde_json::from_slice(text).map_err(Self::none)?;
        let contract = value["contract"].as_u64();
        if let Some(contract) = contract.filter(|contract| *contract != CONTRACT) {
            let aula = value["aula"].as_str().unwrap_or_default();
            let fix = if contract < CONTRACT {
                "update @beff/aula-cli in the project"
            } else {
                "update aula-cloud"
            };
            return Err(Failure::failed(format!(
                "aula {aula} writes contract {contract}: this install reads contract {CONTRACT}: {fix}"
            )));
        }
        serde_json::from_value(value).map(Self).map_err(Self::none)
    }

    /// The time of each part of the command. A build that failed has none.
    pub fn times(&self) -> Option<Vec<StepTime>> {
        let BuildEnd::Built(BuiltSite { times, .. }) = &self.0.end else { return None };
        let parts =
            [(Step::Check, times.check), (Step::Speak, times.speak), (Step::Save, times.save)];
        Some(parts.map(|(step, ms)| StepTime { step, ms }).into())
    }

    /// Takes the warnings of the check.
    pub fn take_warnings(&mut self) -> Vec<Finding> {
        mem::take(&mut self.0.warnings)
    }

    /// The site that aula `version` made, or the errors of the check.
    pub fn built(self, version: &str) -> Result<BuiltSite, Failure> {
        let site = match self.0.end {
            BuildEnd::Built(site) => site,
            BuildEnd::Failed { errors } if errors.is_empty() => {
                return Err(Self::none("a failed build has no error"));
            }
            BuildEnd::Failed { errors } => {
                return Err(Failure { printed: true, ..Failure::check(errors) });
            }
        };
        if self.0.aula != version {
            return Err(Self::none(format!("it is of aula {}", self.0.aula)));
        }
        if site.videos.is_empty() {
            return Err(Self::none("the site has no video"));
        }
        for video in &site.videos {
            let id = &video.id;
            let mut parts = Path::new(id).components();
            let one = matches!((parts.next(), parts.next()), (Some(Component::Normal(name)), None) if name == &**id);
            if !one {
                return Err(Self::none(format!(
                    "the id {id} of a video is not the name of a folder"
                )));
            }
            // The activity has the title of a video in a JSONB, which refuses this character.
            if video.title.contains('\0') {
                return Err(Failure::failed(format!(
                    "the title of the video {id} has the character NUL"
                )));
            }
        }
        Ok(site)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_file_of_another_contract_says_which_side_is_behind() {
        let refused = |contract: u64| {
            let text = format!(r#"{{"contract":{contract},"aula":"1.9.0"}}"#);
            Read::parse(text.as_bytes()).err().unwrap().to_string()
        };
        assert_eq!(
            refused(CONTRACT - 1),
            "aula 1.9.0 writes contract 0: this install reads contract 1: update @beff/aula-cli in the project"
        );
        assert_eq!(
            refused(CONTRACT + 1),
            "aula 1.9.0 writes contract 2: this install reads contract 1: update aula-cloud"
        );
    }

    #[test]
    fn a_title_has_no_nul() {
        let refused = |title: &str| {
            let result = json!({
                "contract": CONTRACT, "aula": "1.9.0", "warnings": [], "result": "built",
                "times": { "check": 1, "speak": 1, "save": 1 }, "root": "video", "playlists": [],
                "videos": [{
                    "id": "one", "linkId": "k3j9", "title": title, "seconds": 1, "narrator": "nova",
                    "voices": ["nova"], "picture": "ab.png", "chapters": [], "text": "ab", "play": "cd",
                }],
            });
            let read = Read::parse(result.to_string().as_bytes()).ok().unwrap();
            read.built("1.9.0").err().map(|refused| refused.to_string())
        };
        assert_eq!(refused("One"), None);
        assert_eq!(
            refused("One\0").as_deref(),
            Some("the title of the video one has the character NUL")
        );
    }
}
