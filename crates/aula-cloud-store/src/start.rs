//! The start of a server: it waits for Postgres, for the bucket, and the git + build server for the frontend server.

use std::time::Duration;

use tokio::time::{Instant, sleep};

use crate::Failure;

/// The longest wait of a server for one of them.
pub const LONGEST: Duration = Duration::from_mins(5);
/// The time between two tries.
const PAUSE: Duration = Duration::from_secs(2);
/// The longest wait for the answer of one try.
pub(crate) const ONE_TRY: Duration = Duration::from_secs(10);

/// Why a try did not open.
#[derive(Debug)]
pub(crate) enum Refused {
    /// It can open later. The same problem has the same text at each try.
    NotYet(String),
    /// A wait does not help.
    Wrong(Failure),
}

impl Refused {
    /// No answer came in [`ONE_TRY`].
    pub(crate) fn no_answer() -> Self {
        Self::NotYet(format!("no answer in {} seconds", ONE_TRY.as_secs()))
    }
}

/// Tries `open` each 2 seconds until it opens, it is wrong, or the time `longest` ends. The log says why it waits for `what`.
pub(crate) async fn wait<T>(
    what: &str,
    longest: Duration,
    open: impl AsyncFnMut() -> Result<T, Refused>,
) -> Result<T, Failure> {
    wait_and_say(what, longest, open, |line| eprintln!("{line}")).await
}

/// As [`wait`]. `say` gets each line of the log.
async fn wait_and_say<T>(
    what: &str,
    longest: Duration,
    mut open: impl AsyncFnMut() -> Result<T, Refused>,
    mut say: impl FnMut(String),
) -> Result<T, Failure> {
    let end = Instant::now() + longest;
    let time = match longest.as_secs() {
        seconds @ ..60 => format!("{seconds} seconds"),
        seconds => format!("{} minutes", seconds / 60),
    };
    let mut said = None;
    loop {
        let reason = match open().await {
            Ok(opened) => return Ok(opened),
            Err(Refused::Wrong(error)) => return Err(error),
            Err(Refused::NotYet(reason)) => reason,
        };
        if Instant::now() >= end {
            return Err(format!("{what} was not ready after {time}: {reason}").into());
        }
        if said.as_ref() != Some(&reason) {
            say(format!("aula-cloud waits for {what}, for {time} at most: {reason}"));
            said = Some(reason);
        }
        sleep(PAUSE).await;
    }
}

#[cfg(test)]
mod tests;
