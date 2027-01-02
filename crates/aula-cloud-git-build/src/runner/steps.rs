//! The steps of a build and their failures.

use std::fmt;
use std::future::Future;
use std::io;
use std::time::Duration;

use aula_contract::Finding;
use aula_diagnostic::duration_text;

use crate::runner::Site;

/// A step of a build.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// The files of the commit.
    GitCheckout,
    /// The packages of the project.
    NpmCi,
    /// The program of the version of aula.
    AulaProgram,
    /// `aula build-cloud`: the check, the speech and the files of the videos.
    Build,
}

impl Step {
    /// The name that people read.
    pub fn name(self) -> &'static str {
        match self {
            Self::GitCheckout => "git checkout",
            Self::NpmCi => "npm ci",
            Self::AulaProgram => "aula program",
            Self::Build => "build",
        }
    }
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

/// The end of a build.
#[derive(Debug)]
pub struct Report {
    /// The warnings of the check. A build that failed after its check has them too.
    pub warnings: Vec<Finding>,
    /// What it made, or why it made nothing.
    pub result: Result<Site, BuildFailure>,
}

/// Why there is no site.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BuildFailure {
    /// Who can fix it.
    pub state: State,
    /// The errors of the check, or one error with the text of the step that failed.
    pub errors: Vec<Finding>,
    /// Whether the aula program printed the errors, so that the lines of the step have them.
    pub printed: bool,
}

/// The state of a build that did not pass.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    /// The project is wrong: a new commit fixes it.
    Failed,
    /// The server or its network stopped the build: a retry can pass.
    Stopped,
}

impl BuildFailure {
    /// A failure of the project.
    pub fn failed(errors: impl Into<String>) -> Self {
        Self::check(vec![Finding::text(errors)])
    }

    /// A failure with the errors of the check.
    pub fn check(errors: Vec<Finding>) -> Self {
        Self { state: State::Failed, errors, printed: false }
    }

    /// A failure of the server or of its network.
    pub fn stopped(error: impl fmt::Display) -> Self {
        let errors = vec![Finding::text(format!("the work stopped: {error}"))];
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
impl fmt::Display for BuildFailure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&text(&self.errors))
    }
}

/// The text of `errors`, each on lines of its own.
#[must_use]
pub fn text(errors: &[Finding]) -> String {
    errors.iter().map(ToString::to_string).collect::<Vec<_>>().join("\n")
}

/// An error of the system is not one of the project.
impl From<io::Error> for BuildFailure {
    fn from(error: io::Error) -> Self {
        Self::stopped(error)
    }
}

/// A kept file that cannot be read, locked or written is an error of the system too.
impl From<cached_dag::NodeError> for BuildFailure {
    fn from(error: cached_dag::NodeError) -> Self {
        match error {
            cached_dag::NodeError::File(error) => Self::stopped(error),
            cached_dag::NodeError::TooLarge(_) | cached_dag::NodeError::Panic(_) => {
                unreachable!("the build runner has no nodes")
            }
        }
    }
}

/// `work`, or a failure when it takes more than `most`.
pub(crate) async fn within<T>(
    step: Step,
    most: Duration,
    work: impl Future<Output = Result<T, BuildFailure>>,
) -> Result<T, BuildFailure> {
    let late = |_| {
        let most = duration_text(most.as_secs_f64(), 0);
        BuildFailure::stopped(format!("{} took more than {most}", step.name()))
    };
    tokio::time::timeout(most, work).await.map_err(late)?
}
