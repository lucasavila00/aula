//! The steps of a build: their times and their log.

use std::time::Instant;

use aula_cloud_build::text;
use aula_cloud_store::log::{Log, QUEUE};
use aula_cloud_store::stored::{BuildResult, StepTime};
use aula_contract::Finding;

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
    pub fn waited(&mut self, ms: i64) {
        let ms = u64::try_from(ms).unwrap_or_default();
        self.times.push(StepTime { step: QUEUE.to_owned(), ms });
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
            let ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);
            self.times.push(StepTime { step: step.to_owned(), ms });
        }
    }

    /// Adds the steps that the build runner measured.
    pub fn add(&mut self, steps: &[aula_cloud_build::StepTime]) {
        let times =
            steps.iter().map(|time| StepTime { step: time.step.name().to_owned(), ms: time.ms });
        self.times.extend(times);
    }

    /// The build ends: its result, and its log with the errors. `failed`: the video or the project is wrong.
    pub fn end(
        mut self,
        failed: bool,
        errors: Vec<Finding>,
        warnings: Vec<Finding>,
    ) -> (BuildResult, Log) {
        self.close();
        if !self.printed {
            if failed {
                self.log.failed();
            }
            self.log.errors(&text(&errors));
        }
        (BuildResult { errors, warnings, steps: self.times }, self.log)
    }
}
