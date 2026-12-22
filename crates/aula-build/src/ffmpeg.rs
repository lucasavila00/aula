//! ffmpeg, the one program that a run starts. Each process is a job (`jobs.rs`), and it ends with the
//! run.

use std::io::{self, ErrorKind, Read};
use std::os::unix::process::ExitStatusExt;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::thread;

use nix::sys::signal::Signal;
use serde::Serialize;

use crate::host::Failure;

/// How ffmpeg ended (`Ran` of packages/aula-cli/src/capabilities.ts).
#[derive(Debug, Serialize)]
pub struct Ran {
    /// `None` after a signal.
    code: Option<i32>,
    signal: Option<&'static str>,
    stdout: String,
    stderr: String,
}

/// Writes the input of ffmpeg.
type Feed<'a> = &'a mut dyn FnMut(&mut ChildStdin) -> Result<(), Failure>;

/// Whether the run ended, and the processes of its jobs.
#[derive(Default)]
pub struct Stop {
    ended: AtomicBool,
    children: Mutex<Vec<Child>>,
}

impl Stop {
    /// An error when the run ended: a job asks between two steps, and gives the error up. No code gets
    /// it.
    pub fn check(&self) -> Result<(), Failure> {
        if self.ended.load(Ordering::Relaxed) {
            Err("the run ended".to_owned().into())
        } else {
            Ok(())
        }
    }

    /// Ends the run: no process starts after this, and the processes stop.
    pub fn end(&self) {
        let mut children = self.children();
        self.ended.store(true, Ordering::Relaxed);
        for child in children.iter_mut() {
            let _ = child.kill();
        }
    }

    fn children(&self) -> MutexGuard<'_, Vec<Child>> {
        self.children.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Runs `command` to its end, with the input that `feed` writes. `None` when no program has its name.
    /// An error of `feed` stops it.
    pub fn run(
        &self,
        mut command: Command,
        feed: Option<Feed<'_>>,
    ) -> Result<Option<Ran>, Failure> {
        let input = if feed.is_some() { Stdio::piped() } else { Stdio::null() };
        command.stdin(input).stdout(Stdio::piped()).stderr(Stdio::piped());
        let (id, stdin, stdout, stderr) = {
            // One start at a time: no other process gets the pipes of this one, and `end` sees it.
            let mut children = self.children();
            self.check()?;
            let mut child = match command.spawn() {
                Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
                child => child.map_err(|error| cannot_run(&error))?,
            };
            let pipes = (child.id(), child.stdin.take(), child.stdout.take(), child.stderr.take());
            children.push(child);
            pipes
        };
        let (fed, stdout, stderr) = thread::scope(|scope| {
            let stdout = scope.spawn(|| text_of(stdout));
            let stderr = scope.spawn(|| text_of(stderr));
            // The end of `stdin` is the end of the input.
            let fed = match (feed, stdin) {
                (Some(feed), Some(mut stdin)) => feed(&mut stdin),
                _ => Ok(()),
            };
            if fed.is_err() {
                for child in self.children().iter_mut().filter(|child| child.id() == id) {
                    let _ = child.kill();
                }
            }
            (fed, stdout.join().unwrap_or_default(), stderr.join().unwrap_or_default())
        });
        // It closed its outputs: it ends now.
        let child = {
            let mut children = self.children();
            let at = children.iter().position(|child| child.id() == id);
            at.map(|at| children.swap_remove(at))
        };
        let mut child = child.expect("only this job takes its process");
        let status = child.wait().map_err(|error| cannot_run(&error))?;
        fed?;
        let signal = status.signal().and_then(|signal| Signal::try_from(signal).ok());
        Ok(Some(Ran { code: status.code(), signal: signal.map(Signal::as_str), stdout, stderr }))
    }
}

/// The failure of an ffmpeg that does not start.
pub fn cannot_run(error: &io::Error) -> Failure {
    format!("cannot run ffmpeg: {error}").into()
}

/// All that `output` gives.
fn text_of(output: Option<impl Read>) -> String {
    let mut bytes = Vec::new();
    if let Some(mut output) = output {
        let _ = output.read_to_end(&mut bytes);
    }
    String::from_utf8_lossy(&bytes).into_owned()
}
