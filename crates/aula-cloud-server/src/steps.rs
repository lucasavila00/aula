//! The times of the steps of a build.

use std::time::{Duration, Instant};

use tokio::sync::watch;

use crate::stored::StepTime;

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
            self.times.push(step_time(step, start.elapsed()));
        }
    }

    /// Adds the steps that the build runner measured.
    pub fn add(&mut self, steps: &[aula_cloud_build::StepTime]) {
        let steps = steps.iter();
        self.times
            .extend(steps.map(|time| step_time(time.step.name(), Duration::from_millis(time.ms))));
    }

    pub fn end(mut self) -> Vec<StepTime> {
        self.close();
        self.times
    }
}

fn step_time(step: &str, time: Duration) -> StepTime {
    StepTime { step: step.to_owned(), ms: (time.as_secs_f64() * 1000.0).round() }
}
