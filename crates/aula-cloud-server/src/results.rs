//! The result of a build: the file `builds/<build id>.json`, written one time when the build ends
//! (`BuildResult` of `docs/contracts/stored-data.md`).

use std::collections::BTreeMap;
use std::io;
use std::time::Instant;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::watch;

use crate::files::Files;
use crate::speech::VoiceName;

/// The end of a build, and the time of each step that ran.
#[derive(Serialize, Deserialize)]
pub struct BuildResult {
    #[serde(flatten)]
    pub outcome: Outcome,
    pub steps: Vec<StepTime>,
}

/// How a build ended.
#[derive(Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum Outcome {
    Passed(Passed),
    /// The repository is wrong: a new commit fixes it.
    Failed {
        errors: String,
    },
    /// The server stopped the build: a person retries it.
    Stopped {
        errors: String,
    },
    /// The person has no build left in this hour.
    Refused {
        errors: String,
    },
}

/// The site of a build that passed. Its audio is in the store.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Passed {
    /// The id of the site.
    pub site: String,
    /// The ids of its videos.
    pub videos: Vec<String>,
    /// The voices of each video, by its id.
    pub narrators: BTreeMap<String, NarratorPick>,
    /// The voices that have audio. The names stay when the install no longer offers a voice.
    pub prepared_voices: Vec<VoiceName>,
    /// The snapshot, which `aula_site::snapshot` reads.
    pub snapshot: Value,
}

/// The voices that a video asks for.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NarratorPick {
    /// The voice at the start.
    pub narrator: String,
    /// The voices that have audio.
    pub pre_narrators: Vec<String>,
}

/// The time of a step.
#[derive(Serialize, Deserialize)]
pub struct StepTime {
    pub step: String,
    pub ms: u64,
}

fn key(id: &str) -> String {
    format!("builds/{id}.json")
}

/// The result of the build `id`, or `None` while it is not ended.
pub fn read(files: &Files, id: &str) -> io::Result<Option<BuildResult>> {
    let Some(file) = files.read(&key(id))? else { return Ok(None) };
    Ok(Some(serde_json::from_reader(io::BufReader::new(file))?))
}

/// Writes the result of the build `id`, and gives the one that the store has: the first write wins.
pub fn write(files: &Files, id: &str, result: BuildResult) -> io::Result<BuildResult> {
    files.write(&key(id), &serde_json::to_vec(&result)?)?;
    Ok(read(files, id)?.unwrap_or(result))
}

/// Measures the steps of a build.
#[derive(Default)]
pub struct Steps {
    now: Option<(&'static str, Instant)>,
    times: Vec<StepTime>,
    shown: Option<watch::Sender<&'static str>>,
}

impl Steps {
    pub fn start(step: &'static str) -> Self {
        Self { now: Some((step, Instant::now())), ..Self::default() }
    }

    /// Gives each next step to `shown`.
    pub fn show(&mut self, shown: watch::Sender<&'static str>) {
        self.shown = Some(shown);
    }

    /// Closes the channel of `show`.
    pub fn hide(&mut self) {
        self.shown = None;
    }

    /// Ends the step that runs, and starts `step`.
    pub fn next(&mut self, step: &'static str) {
        self.close();
        self.now = Some((step, Instant::now()));
        self.say(step);
    }

    /// Shows `step`. Its time comes with `add`.
    pub fn say(&self, step: &'static str) {
        if let Some(shown) = &self.shown {
            shown.send_replace(step);
        }
    }

    /// Ends the step that runs.
    pub fn close(&mut self) {
        if let Some((step, start)) = self.now.take() {
            let ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);
            self.times.push(StepTime { step: step.to_owned(), ms });
        }
    }

    /// Adds the steps that the build runner measured.
    pub fn add(&mut self, steps: &[aula_cloud_build::StepTime]) {
        let steps = steps.iter();
        self.times
            .extend(steps.map(|time| StepTime { step: time.step.name().into(), ms: time.ms }));
    }

    pub fn end(mut self) -> Vec<StepTime> {
        self.close();
        self.times
    }
}
