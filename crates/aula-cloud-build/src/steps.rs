//! The steps of a build, their times and their failures.

use std::fmt;
use std::future::Future;
use std::io;
use std::time::{Duration, Instant};

use aula_contract::BuildWarning;
use serde::{Deserialize, Serialize};

/// A step of a build.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Step {
    /// The files of the commit.
    #[serde(rename = "git checkout")]
    GitCheckout,
    /// The packages of the repository.
    #[serde(rename = "npm ci")]
    NpmCi,
    /// The program of the version of aula.
    #[serde(rename = "aula program")]
    AulaProgram,
    /// The check, which is the first part of `aula build`. It has a time, and it never starts.
    #[serde(rename = "aula check")]
    AulaCheck,
    /// The command `aula build`.
    #[serde(rename = "aula build")]
    AulaBuild,
    /// The speech of the sentences.
    #[serde(rename = "narration")]
    Narration,
    /// The final sounds of the chapters.
    #[serde(rename = "aula mix")]
    AulaMix,
}

impl Step {
    /// The name that people read.
    pub fn name(self) -> &'static str {
        match self {
            Self::GitCheckout => "git checkout",
            Self::NpmCi => "npm ci",
            Self::AulaProgram => "aula program",
            Self::AulaCheck => "aula check",
            Self::AulaBuild => "aula build",
            Self::Narration => "narration",
            Self::AulaMix => "aula mix",
        }
    }
}

/// The time of a step.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct StepTime {
    /// The step.
    pub step: Step,
    /// Its time in milliseconds.
    pub ms: u64,
}

/// The end of a build or of its narration.
#[derive(Debug)]
pub struct Report<T> {
    /// The steps that ran, in order. When the result is a failure, the last one failed.
    pub steps: Vec<StepTime>,
    /// The warnings of the check. A build that failed after its check has them too.
    pub warnings: Vec<BuildWarning>,
    /// What it made, or why it made nothing.
    pub result: Result<T, Failure>,
}

/// Why there is no site.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Failure {
    /// Who can fix it.
    pub state: State,
    /// What people read.
    pub errors: String,
}

/// The state of a build that did not pass.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// The repository is wrong: a new commit fixes it.
    Failed,
    /// The server or its network stopped the build: a retry can pass.
    Stopped,
}

impl Failure {
    pub(crate) fn failed(errors: impl Into<String>) -> Self {
        Self { state: State::Failed, errors: errors.into() }
    }

    pub(crate) fn stopped(error: impl fmt::Display) -> Self {
        Self { state: State::Stopped, errors: format!("the build stopped:\n{error}") }
    }

    /// A failure of the repository in `step`.
    pub(crate) fn of(step: &str, errors: impl fmt::Display) -> Self {
        Self::failed(format!("{step} failed:\n{errors}"))
    }
}

/// An error of the system is not one of the repository.
impl From<io::Error> for Failure {
    fn from(error: io::Error) -> Self {
        Self::stopped(error)
    }
}

/// `work`, or a failure when it takes more than `most`.
pub(crate) async fn within<T>(
    step: Step,
    most: Duration,
    work: impl Future<Output = Result<T, Failure>>,
) -> Result<T, Failure> {
    let late = |_| Failure::stopped(format!("{} took more than {most:?}", step.name()));
    tokio::time::timeout(most, work).await.map_err(late)?
}

/// Measures the steps.
pub(crate) struct Steps<F> {
    started: F,
    now: Option<(Step, Instant)>,
    times: Vec<StepTime>,
    phases: Option<Vec<StepTime>>,
    /// The warnings of the check.
    pub warnings: Vec<BuildWarning>,
}

impl<F: FnMut(Step)> Steps<F> {
    pub fn new(started: F) -> Self {
        Self { started, now: None, times: Vec::new(), phases: None, warnings: Vec::new() }
    }

    /// Ends the step that runs, and starts `step`.
    pub fn start(&mut self, step: Step) {
        self.close();
        self.now = Some((step, Instant::now()));
        (self.started)(step);
    }

    /// The parts of the step that runs, in place of its time.
    pub fn phases(&mut self, phases: Vec<StepTime>) {
        self.phases = Some(phases);
    }

    pub fn end<T>(mut self, result: Result<T, Failure>) -> Report<T> {
        self.close();
        Report { steps: self.times, warnings: self.warnings, result }
    }

    fn close(&mut self) {
        let Some((step, start)) = self.now.take() else { return };
        let ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);
        let whole = vec![StepTime { step, ms }];
        self.times.extend(self.phases.take().unwrap_or(whole));
    }
}
