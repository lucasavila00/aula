//! The steps of a build: their times and their log.

use std::time::{Duration, Instant};

use aula_cloud_build::text;
use aula_contract::Finding;

use crate::log::Log;
use crate::stored::{BuildResult, End, StepTime};

/// Each step of a build that passes, in order.
pub const ORDER: [&str; 8] =
    [QUEUE, "git checkout", "npm ci", "aula program", "aula build", "store", NARRATION, "aula mix"];
/// The step that makes the speech.
pub const NARRATION: &str = "narration";
/// The step before the build has a place to run.
pub const QUEUE: &str = "queue";

/// Measures the steps of a build, and writes its log.
pub struct Steps {
    pub log: Log,
    /// Whether the log has the error of the build already: the aula program printed it.
    pub printed: bool,
    now: Option<(&'static str, Instant)>,
    times: Vec<StepTime>,
}

impl Steps {
    /// The steps of a build that continues `log`.
    pub fn new(log: Log) -> Self {
        Self { log, printed: false, now: None, times: Vec::new() }
    }

    /// The build waited `ms` milliseconds in the queue.
    pub fn waited(&mut self, ms: f64) {
        self.times.push(StepTime { step: QUEUE.to_owned(), ms: ms.round() });
    }

    /// Ends the step that runs, and starts `step`.
    pub fn next(&mut self, step: &'static str) {
        self.close();
        self.now = Some((step, Instant::now()));
        self.say(step);
    }

    /// Shows `step`. Its time comes with `add`.
    pub fn say(&mut self, step: &'static str) {
        self.log.step(step);
    }

    /// Ends the step that runs.
    pub fn close(&mut self) {
        if let Some((step, start)) = self.now.take() {
            self.times.push(step_time(step, start.elapsed()));
        }
    }

    /// Adds the steps that the build runner measured.
    pub fn add(&mut self, steps: &[aula_cloud_build::StepTime]) {
        let steps = steps.iter();
        self.times
            .extend(steps.map(|time| step_time(time.step.name(), Duration::from_millis(time.ms))));
    }

    /// The build ends with `end`: its result, and its log with the errors.
    pub fn end(mut self, end: End, warnings: Vec<Finding>) -> (BuildResult, Log) {
        self.close();
        if !self.printed {
            if matches!(end, End::Failed { .. }) {
                self.log.failed();
            }
            self.log.errors(&text(end.errors()));
        }
        (BuildResult { end, warnings, steps: self.times }, self.log)
    }
}

fn step_time(step: &str, time: Duration) -> StepTime {
    StepTime { step: step.to_owned(), ms: (time.as_secs_f64() * 1000.0).round() }
}
