//! The steps of a build, their times and their failures.

use std::fmt;
use std::future::Future;
use std::io;
use std::time::{Duration, Instant};

use aula_contract::Finding;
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

/// What a build does now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Event<'a> {
    /// A step started, and the step before it ended.
    Started(Step),
    /// The step that runs says this line, at this moment. The code of a video can write it, so it is only text.
    Line(&'a str),
}

/// Gets each line of a step at the moment that it comes.
pub type Say<'a> = &'a mut (dyn FnMut(&str) + Send);

/// The end of a build or of its narration.
#[derive(Debug)]
pub struct Report<T> {
    /// The steps that ran, in order. When the result is a failure, the last one failed.
    pub steps: Vec<StepTime>,
    /// The warnings of the check. A build that failed after its check has them too.
    pub warnings: Vec<Finding>,
    /// What it made, or why it made nothing.
    pub result: Result<T, Failure>,
}

/// Why there is no site.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Failure {
    /// Who can fix it.
    pub state: State,
    /// The errors of the check, or one error with the text of the step that failed.
    pub errors: Vec<Finding>,
    /// Whether the aula program printed the errors, so that the lines of the step have them.
    pub printed: bool,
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
    /// A failure of the repository.
    pub fn failed(errors: impl Into<String>) -> Self {
        Self::check(vec![Finding::text(errors)])
    }

    /// A failure with the errors of the check.
    pub fn check(errors: Vec<Finding>) -> Self {
        Self { state: State::Failed, errors, printed: false }
    }

    /// A failure of the server or of its network.
    pub fn stopped(error: impl fmt::Display) -> Self {
        let errors = vec![Finding::text(format!("the build stopped: {error}"))];
        Self { state: State::Stopped, errors, printed: false }
    }

    /// The same failure, whose text starts with `what`.
    #[must_use]
    pub fn within(mut self, what: impl fmt::Display) -> Self {
        for error in &mut self.errors {
            error.message = format!("{what}: {}", error.message);
        }
        self
    }
}

/// The text of each error, on lines of its own.
impl fmt::Display for Failure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&text(&self.errors))
    }
}

/// The text of `errors`, each on lines of its own.
#[must_use]
pub fn text(errors: &[Finding]) -> String {
    errors.iter().map(ToString::to_string).collect::<Vec<_>>().join("\n")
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
    happens: F,
    now: Option<(Step, Instant)>,
    times: Vec<StepTime>,
    phases: Option<Vec<StepTime>>,
    /// The warnings of the check.
    pub warnings: Vec<Finding>,
}

impl<F: FnMut(Event<'_>)> Steps<F> {
    pub fn new(happens: F) -> Self {
        Self { happens, now: None, times: Vec::new(), phases: None, warnings: Vec::new() }
    }

    /// Ends the step that runs, and starts `step`.
    pub fn start(&mut self, step: Step) {
        self.close();
        self.now = Some((step, Instant::now()));
        (self.happens)(Event::Started(step));
    }

    /// The step that runs says `line`.
    pub fn say(&mut self, line: &str) {
        (self.happens)(Event::Line(line));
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
