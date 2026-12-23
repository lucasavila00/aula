//! The metadata file of `aula build` (contract 1, "The metadata file"). The code of a video can write it, so
//! each value is checked before the server uses it.

use std::collections::{HashMap, HashSet};
use std::fmt;
use std::mem;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Number, Value};
use sha2::{Digest as _, Sha256};

use crate::{Failure, Step, StepTime};

/// The contract of the build and of the player that this server follows.
pub const CONTRACT: u64 = 1;

/// The metadata of a build that passed.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Metadata {
    /// The version of aula that made the site.
    pub aula: String,
    /// The time of each part.
    pub times: Times,
    /// What the site lists.
    pub site: SiteList,
    /// Each video, in the order of the site. One or more.
    pub videos: Vec<Video>,
    /// Each CDN file that a player of the site can load.
    pub cdn: Vec<Cdn>,
    /// Each narration cue.
    pub cues: Vec<CueOfVideo>,
    /// The snapshot, which `aula_site::snapshot` reads.
    pub snapshot: Value,
    /// The warnings of the check. An older aula writes none.
    #[serde(default)]
    warnings: Vec<Finding>,
}

/// The time of each part of a build in milliseconds.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Times {
    /// The check.
    pub check: u64,
    /// The site.
    pub site: u64,
}

/// What a site lists.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SiteList {
    /// What the root of the site is.
    pub root: Root,
    /// Each series.
    pub series: Vec<Series>,
}

/// What the root of a site is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Root {
    /// One video.
    Video,
    /// One series.
    Series,
    /// More series.
    Library,
}

/// A series.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Series {
    /// Its title.
    pub title: String,
    /// The ids of its videos, in order.
    pub videos: Vec<String>,
}

/// A video of the site.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Video {
    /// The id of the video.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The first paragraph of its description.
    pub description: Option<String>,
    /// The number of its chapters.
    pub chapters: u32,
    /// The path of its page from the root of the site: empty, or it ends with `/`.
    pub page: String,
    /// The PNG file of its thumbnail.
    pub thumbnail: PathBuf,
    /// The id of its first narrator.
    pub narrator: String,
    /// The ids of the voices that need audio.
    pub pre_narrators: Vec<String>,
}

/// A file of aula's CDN.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Cdn {
    /// Its key.
    pub key: String,
    /// The SHA-256 of its bytes.
    pub sha256: String,
    /// Its size.
    pub bytes: u64,
}

/// A narration cue of a video.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CueOfVideo {
    /// The id of the video.
    pub video: String,
    /// The cue.
    pub key: CueKey,
}

/// What a cue says, for each voice.
// The hash of a cue is that of its JSON, with the names in this order.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CueKey {
    build: String,
    /// The language: `en`, `es` or `pt-br`.
    pub language: String,
    plain: Vec<String>,
    sentence_pause: Number,
    sentences: Vec<Number>,
    words: Vec<String>,
}

/// A cue in one voice: what the hash is made of.
#[derive(Serialize)]
struct Cue<'a> {
    key: &'a CueKey,
    voice: &'a str,
}

/// A cue to narrate.
#[derive(Clone, Debug, Serialize)]
pub struct MissingCue {
    /// The name of its audio.
    pub hash: String,
    /// The cue.
    pub key: CueKey,
    /// The id of the voice.
    pub voice: String,
}

/// An error of the check, or a warning, which has the name of its rule.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Finding {
    /// The id of the video. `None`: the finding is of the repository.
    pub video: Option<String>,
    /// The number of the chapter. `None`: the finding is of the video or of the repository.
    pub chapter: Option<u32>,
    /// What is wrong.
    pub message: String,
    /// How to correct it.
    pub fix: Option<String>,
    /// The name of the rule.
    pub rule: Option<String>,
}

/// The time of a check that found errors.
#[derive(Deserialize)]
pub struct CheckTime {
    check: u64,
}

/// The two forms of the metadata file.
#[derive(Deserialize)]
#[serde(tag = "result", rename_all = "lowercase")]
pub enum Read {
    Built(Metadata),
    Failed {
        errors: Vec<Finding>,
        #[serde(default)]
        warnings: Vec<Finding>,
        times: CheckTime,
    },
}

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
        serde_json::from_value(value).map_err(Self::none)
    }

    pub fn times(&self) -> Vec<StepTime> {
        match self {
            Self::Built(Metadata { times, .. }) => vec![
                StepTime { step: Step::AulaCheck, ms: times.check },
                StepTime { step: Step::AulaBuild, ms: times.site },
            ],
            Self::Failed { times, .. } => vec![StepTime { step: Step::AulaCheck, ms: times.check }],
        }
    }

    /// Takes the warnings of the check.
    pub fn take_warnings(&mut self) -> Vec<Finding> {
        match self {
            Self::Built(Metadata { warnings, .. }) | Self::Failed { warnings, .. } => {
                mem::take(warnings)
            }
        }
    }

    /// Checks that each thumbnail is a file of the folder `thumbnails`.
    pub fn check_thumbnails(&self, thumbnails: &Path) -> Result<(), Failure> {
        let Self::Built(metadata) = self else { return Ok(()) };
        for Video { id, thumbnail, .. } in &metadata.videos {
            let file = thumbnail.symlink_metadata().is_ok_and(|found| found.is_file());
            if thumbnail.parent() != Some(thumbnails) || !file {
                return Err(Failure::failed(format!(
                    "the site of aula build is refused: the video {id} has no thumbnail"
                )));
            }
        }
        Ok(())
    }

    /// The metadata of the site that aula `version` made, or the errors of the check.
    pub fn built(self, version: &str) -> Result<Metadata, Failure> {
        let metadata = match self {
            Self::Built(metadata) => metadata,
            Self::Failed { errors, .. } if errors.is_empty() => {
                return Err(Self::none("a failed check has no error"));
            }
            Self::Failed { errors, .. } => {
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
        for Video { id, page, .. } in &metadata.videos {
            if !page.is_empty() && !page.ends_with('/') {
                return Err(Self::none(format!("the page {page} of {id} does not end with /")));
            }
        }
        Ok(metadata)
    }
}

impl fmt::Display for Finding {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match (&self.video, self.chapter) {
            (None, _) => f.write_str("the repository")?,
            (Some(video), None) => f.write_str(video)?,
            (Some(video), Some(chapter)) => write!(f, "{video}, chapter {chapter}")?,
        }
        write!(f, ": {}", self.message)?;
        if let Some(rule) = &self.rule {
            write!(f, " ({rule})")?;
        }
        match self.fix.as_deref() {
            None | Some("") => Ok(()),
            Some(fix) => write!(f, "\n  fix: {fix}"),
        }
    }
}

impl Metadata {
    /// The cues of the build, each one time. The voices of a cue are next to each other: `aula narrate`
    /// keeps its last speeches, so it speaks a cue one time for a voice of aula and for the times of the
    /// others.
    pub(crate) fn cues(&self) -> Result<Vec<MissingCue>, Failure> {
        let voices: HashMap<&str, &Vec<String>> =
            self.videos.iter().map(|video| (&*video.id, &video.pre_narrators)).collect();
        let (mut hashes, mut cues) = (HashSet::new(), Vec::new());
        for CueOfVideo { video, key } in &self.cues {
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
}
