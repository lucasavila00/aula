//! The metadata file of `aula build` (contract 1, "The metadata file"). The code of a video can write it, so
//! each value is checked before the server uses it.

use std::collections::{HashMap, HashSet};
use std::fmt;
use std::mem;
use std::path::Path;

use aula_contract::{
    BuildBuilt, BuildCue, BuildCueKey, BuildFailed, BuildMetadata, BuildVideo, CONTRACT, Finding,
    MissingCue,
};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest as _, Sha256};

use crate::{Failure, Step, StepTime};

/// A cue in one voice: what the hash is made of.
#[derive(Serialize)]
struct Cue<'a> {
    key: &'a BuildCueKey,
    voice: &'a str,
}

/// The metadata file, as the program wrote it.
pub struct Read(BuildMetadata);

impl Read {
    /// The failure of a metadata file that is not one.
    pub fn none(why: impl fmt::Display) -> Failure {
        Failure::failed(format!(
            "aula build wrote no metadata file of contract {CONTRACT} (aula-build.json): {why}"
        ))
    }

    pub fn parse(text: &str) -> Result<Self, Failure> {
        let value: Value = serde_json::from_str(text).map_err(Self::none)?;
        let contract = value["contract"].as_u64();
        if let Some(contract) = contract.filter(|contract| *contract != CONTRACT) {
            let aula = value["aula"].as_str().unwrap_or_default();
            return Err(Failure::failed(format!(
                "aula {aula} writes contract {contract}: this install reads contract {CONTRACT}: update aula-cloud"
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
                let lines: Vec<String> = errors.iter().map(ToString::to_string).collect();
                return Err(Failure::of(Step::AulaBuild.name(), lines.join("\n")));
            }
        };
        if metadata.aula != version {
            return Err(Self::none(format!("it is of aula {}", metadata.aula)));
        }
        if metadata.videos.is_empty() {
            return Err(Self::none("the site has no video"));
        }
        for BuildVideo { id, page, .. } in &metadata.videos {
            if !page.is_empty() && !page.ends_with('/') {
                return Err(Self::none(format!("the page {page} of {id} does not end with /")));
            }
        }
        Ok(metadata)
    }
}

/// The cues of the build, each one time. The voices of a cue are next to each other: `aula narrate`
/// keeps its last speeches, so it speaks a cue one time for a voice of aula and for the times of the
/// others.
pub fn cues(metadata: &BuildBuilt) -> Result<Vec<MissingCue>, Failure> {
    let voices: HashMap<&str, &Vec<String>> =
        metadata.videos.iter().map(|video| (&*video.id, &video.pre_narrators)).collect();
    let (mut hashes, mut cues) = (HashSet::new(), Vec::new());
    for BuildCue { video, key } in &metadata.cues {
        let Some(voices) = voices.get(&**video) else {
            return Err(Failure::failed(format!("invalid cue of {video}")));
        };
        for voice in *voices {
            let json = serde_json::to_vec(&Cue { key, voice }).map_err(Failure::stopped)?;
            let hash = format!("{:x}", Sha256::digest(json));
            if hashes.insert(hash.clone()) {
                cues.push(MissingCue { hash, key: key.clone(), voice: voice.clone() });
            }
        }
    }
    Ok(cues)
}
