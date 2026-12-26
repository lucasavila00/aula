//! The metadata file of `aula build` ("The metadata file" of `docs/contracts/build-play.md`). The code of
//! a video can write it, so each value is checked before the server uses it.

use std::fmt;
use std::mem;
use std::path::{Component, Path};

use aula_contract::{BuildBuilt, BuildFailed, BuildMetadata, BuildVideo, CONTRACT, Finding};
use serde_json::Value;

use crate::run::only_files;
use crate::{Failure, Step, StepTime};

/// The metadata file, as the program wrote it.
pub struct Read(BuildMetadata);

impl Read {
    /// The failure of a metadata file that is not one.
    pub fn none(why: impl fmt::Display) -> Failure {
        Failure::failed(format!(
            "aula build wrote no metadata file of the contract (aula-build.json): {why}"
        ))
    }

    pub fn parse(text: &str) -> Result<Self, Failure> {
        let value: Value = serde_json::from_str(text).map_err(Self::none)?;
        let contract = value["contract"].as_u64();
        if let Some(contract) = contract.filter(|contract| *contract != CONTRACT) {
            let aula = value["aula"].as_str().unwrap_or_default();
            let fix = if contract < CONTRACT {
                "update @beff/aula-cli in the repository"
            } else {
                "update aula-cloud"
            };
            return Err(Failure::failed(format!(
                "aula {aula} writes contract {contract}: this install reads contract {CONTRACT}: {fix}"
            )));
        }
        serde_json::from_value(value).map(Self).map_err(Self::none)
    }

    pub fn times(&self) -> Vec<StepTime> {
        match &self.0 {
            BuildMetadata::Built(BuildBuilt { times, .. }) => vec![
                StepTime { step: Step::AulaCheck, ms: times.check },
                StepTime { step: Step::AulaBuild, ms: times.site },
            ],
            BuildMetadata::Failed(BuildFailed { times, .. }) => {
                vec![StepTime { step: Step::AulaCheck, ms: times.check }]
            }
        }
    }

    /// Takes the warnings of the check.
    pub fn take_warnings(&mut self) -> Vec<Finding> {
        match &mut self.0 {
            BuildMetadata::Built(BuildBuilt { warnings, .. })
            | BuildMetadata::Failed(BuildFailed { warnings, .. }) => mem::take(warnings),
        }
    }

    /// Checks that each thumbnail is a file of the folder `thumbnails`.
    pub fn check_thumbnails(&self, thumbnails: &Path) -> Result<(), Failure> {
        let BuildMetadata::Built(built) = &self.0 else { return Ok(()) };
        only_files(thumbnails)?;
        for BuildVideo { id, thumbnail, .. } in &built.videos {
            let file = thumbnail.as_deref().map(Path::new).is_some_and(|file| {
                file.parent() == Some(thumbnails)
                    && file.symlink_metadata().is_ok_and(|found| found.is_file())
            });
            if !file {
                return Err(Failure::failed(format!(
                    "the site of aula build is refused: the video {id} has no thumbnail"
                )));
            }
        }
        Ok(())
    }

    /// The metadata of the site that aula `version` made, or the errors of the check.
    pub fn built(self, version: &str) -> Result<BuildBuilt, Failure> {
        let metadata = match self.0 {
            BuildMetadata::Built(built) => built,
            BuildMetadata::Failed(BuildFailed { errors, .. }) if errors.is_empty() => {
                return Err(Self::none("a failed check has no error"));
            }
            BuildMetadata::Failed(BuildFailed { errors, .. }) => {
                return Err(Failure { printed: true, ..Failure::check(errors) });
            }
        };
        if metadata.aula != version {
            return Err(Self::none(format!("it is of aula {}", metadata.aula)));
        }
        if metadata.videos.is_empty() {
            return Err(Self::none("the site has no video"));
        }
        for BuildVideo { id, page, .. } in &metadata.videos {
            let mut parts = Path::new(id).components();
            let one = matches!((parts.next(), parts.next()), (Some(Component::Normal(name)), None) if name == &**id);
            if !one {
                return Err(Self::none(format!(
                    "the id {id} of a video is not the name of a folder"
                )));
            }
            let file = page.strip_prefix(id).and_then(|file| file.strip_prefix('/'));
            if file.is_none_or(|file| file.is_empty() || file.contains('/')) {
                return Err(Self::none(format!(
                    "the page {page} of {id} is not a file of its folder"
                )));
            }
        }
        Ok(metadata)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_of_another_contract_says_which_side_is_behind() {
        let refused = |contract: u64| {
            let text = format!(r#"{{"contract":{contract},"aula":"1.9.0"}}"#);
            Read::parse(&text).err().unwrap().to_string()
        };
        assert_eq!(
            refused(CONTRACT - 1),
            "aula 1.9.0 writes contract 0: this install reads contract 1: update @beff/aula-cli in the repository"
        );
        assert_eq!(
            refused(CONTRACT + 1),
            "aula 1.9.0 writes contract 2: this install reads contract 1: update aula-cloud"
        );
    }
}
