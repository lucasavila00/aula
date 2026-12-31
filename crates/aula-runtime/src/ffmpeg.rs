//! ffmpeg, which `aula export` starts. Each process ends with its run.

use std::env::split_paths;
use std::io::{self, ErrorKind, Read};
use std::os::unix::process::ExitStatusExt;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;

use aula_diagnostic::Diagnostic;
use nix::sys::signal::Signal;
use rustix::fs::{Access, access};

use crate::chapters::Failed;
use crate::host::Failure;
use crate::{Env, lock};

/// How ffmpeg ended.
pub struct Ran {
    /// Its exit code: none after a signal.
    pub code: Option<i32>,
    /// The signal that ended it.
    pub signal: Option<Signal>,
    /// Its output.
    pub stdout: String,
    /// Its error output.
    pub stderr: String,
}

impl Ran {
    /// An error when it failed.
    pub fn passed(&self) -> Result<(), Failed> {
        let Self { code, signal, stderr, .. } = self;
        if *code == Some(0) {
            return Ok(());
        }
        // aula itself kills an ffmpeg only when its run ended: nothing shows that error.
        if *signal == Some(Signal::SIGKILL) {
            let error =
                "the system stopped ffmpeg. This is almost always because the memory was full.";
            let fix =
                "close other programs, use a lower --resolution, or give the container more memory";
            return Err(Diagnostic::error(error).code("ffmpeg-stopped").hint(fix).into());
        }
        let why = match (stderr.trim(), signal, code) {
            ("", Some(signal), _) => signal.as_str().to_owned(),
            ("", None, code) => format!("exit status: {}", code.unwrap_or_default()),
            (said, ..) => said.to_owned(),
        };
        Err(Failure::from(format!("ffmpeg failed: {why}")).into())
    }

    /// Whether it reads the file of its `-i`: `Input #0, wav, from …`.
    pub fn reads(&self) -> bool {
        self.stderr.contains("Input #0, ")
    }

    /// Whether it finds sound in the file of its `-i`: `Stream #0:1(eng): Audio: aac`.
    pub fn sound(&self) -> bool {
        let mut streams = self.stderr.split("Stream #").skip(1);
        streams.any(|stream| {
            let (name, kind) = stream.split_once(' ').unwrap_or_default();
            name.len() > 1 && name.ends_with(':') && kind.starts_with("Audio:")
        })
    }

    /// The seconds of the file `file` of its `-i`: `Duration: 00:00:10.20, start: …`.
    pub fn seconds(&self, file: &str) -> Result<f64, Failure> {
        let after = self.stderr.split("Duration: ").nth(1);
        let length = after.map(|after| after.split(',').next().unwrap_or(after));
        let length = length.ok_or_else(|| format!("{file}: ffmpeg reports no duration"))?;
        let parts: Result<Vec<f64>, _> =
            length.split(':').map(|part| part.trim().parse()).collect();
        match parts.as_deref() {
            Ok([hours, minutes, seconds]) => Ok(hours * 3600.0 + minutes * 60.0 + seconds),
            _ => Err(format!("{file}: unreadable duration {length}").into()),
        }
    }
}

/// Writes the input of ffmpeg.
type Feed<'a> = &'a mut dyn FnMut(&mut ChildStdin) -> Result<(), Failure>;

/// The `Stop` of a run. The drop stops its processes.
#[derive(Default)]
pub struct Programs(pub Arc<Stop>);

impl Drop for Programs {
    fn drop(&mut self) {
        self.0.end();
    }
}

/// Whether the run ended, and the processes of its native work.
#[derive(Default)]
pub struct Stop {
    ended: AtomicBool,
    children: Mutex<Vec<Child>>,
}

impl Stop {
    /// An error when the run ended: native work asks between two steps, and gives the error up. No code gets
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
        lock(&self.children)
    }

    /// Runs `command` to its end, with the input that `feed` writes. `None` when no program has its name.
    /// An error of `feed` stops it.
    pub fn run(
        &self,
        command: &mut Command,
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
        // It closed its output: it ends now.
        let child = {
            let mut children = self.children();
            let at = children.iter().position(|child| child.id() == id);
            at.map(|at| children.swap_remove(at))
        };
        let mut child = child.expect("only this call takes its process");
        let status = child.wait().map_err(|error| cannot_run(&error))?;
        fed?;
        let signal = status.signal().and_then(|signal| Signal::try_from(signal).ok());
        Ok(Some(Ran { code: status.code(), signal, stdout, stderr }))
    }
}

/// The command of the ffmpeg on the `PATH` of `env`, with no argument. It has only the variables of `env`.
///
/// It has the whole path of the program, and no `pre_exec`: with them, `std` starts a program with `posix_spawn`. Else it copies the
/// memory tables of this process with `fork`, which takes half a second when the process has 7 GB.
pub fn start_ffmpeg(env: &Env) -> io::Result<Command> {
    let path = env.variables.get("PATH").ok_or(ErrorKind::NotFound)?;
    let mut files = split_paths(path).map(|folder| Path::new(&env.cwd).join(folder).join("ffmpeg"));
    let runs = |file: &PathBuf| file.is_file() && access(file, Access::EXEC_OK).is_ok();
    let mut command = Command::new(files.find(runs).ok_or(ErrorKind::NotFound)?);
    command.env_clear().envs(&env.variables).current_dir(&env.cwd);
    Ok(command)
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
