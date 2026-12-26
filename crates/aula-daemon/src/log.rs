//! The log of the daemon.

use std::io::Write;
use std::sync::{Mutex, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

/// The lines of the daemon.
pub struct Log(Mutex<Box<dyn Write + Send>>);

impl Log {
    pub fn new(to: impl Write + Send + 'static) -> Self {
        Self(Mutex::new(Box::new(to)))
    }

    /// Writes `line`, with the time in front of it.
    pub fn line(&self, line: &str) {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
        let (hour, minute, second) = (now / 3600 % 24, now / 60 % 60, now % 60);
        let text = format!("{hour:02}:{minute:02}:{second:02} {line}\n");
        let mut to = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        // A log that takes no line does not stop the commands.
        let _ = to.write_all(text.as_bytes()).and_then(|()| to.flush());
    }
}
