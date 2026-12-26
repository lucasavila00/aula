//! What the code of a command can do outside its isolate: it has the environment of its client, and writes to it.

use std::io::{self, ErrorKind};
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;

use aula_daemon_contract::{Answer, Run, Stream};
use aula_runtime::{Disk, Env, Files, FreeMemory, Host, Limits, MayFetch, StepResult};
use rustix::fs::Mode;
use rustix::process::umask;

use crate::commands::{Commands, Writer, answer};
use crate::machine;

/// The host of one command.
pub struct Remote {
    env: Env,
    umask: u32,
    stdin: Option<String>,
    client: Writer,
    files: Arc<dyn Files>,
    tsc: PathBuf,
}

/// The host and the limits of the command `run` of `client`: all that the command has from its client is here.
pub fn of(commands: &Commands, run: Run, client: Writer) -> io::Result<(Remote, Limits)> {
    let env = Env {
        cwd: run.cwd,
        home: run.home,
        temp: run.temp,
        cores: machine::cores()?,
        terminal: run.terminal,
        variables: run.variables,
        cloud: None,
    };
    let remote = Remote {
        env,
        umask: run.umask,
        stdin: run.stdin,
        client,
        files: (commands.files)(Disk { umask: run.umask }),
        tsc: commands.program.with_file_name("typescript").join("tsc"),
    };
    Ok((remote, Limits::Machine { memory: machine::most_memory() }))
}

impl Remote {
    /// Gives `text` to the client. An error is no error of the command: the client is gone, and the daemon stops the
    /// command.
    fn write(&mut self, to: Stream, text: &str) {
        let _ = answer(&self.client, &Answer::Out { to, text: text.to_owned() });
    }
}

impl Host for Remote {
    fn env(&self) -> Env {
        self.env.clone()
    }
    fn free_memory(&self) -> FreeMemory {
        Arc::new(machine::free_memory)
    }
    fn stdout(&mut self, text: &str) -> io::Result<()> {
        self.write(Stream::Stdout, text);
        Ok(())
    }
    fn stderr(&mut self, text: &str) -> io::Result<()> {
        self.write(Stream::Stderr, text);
        Ok(())
    }
    fn stdin(&mut self) -> io::Result<String> {
        self.stdin.clone().ok_or_else(|| io::Error::other("the client sent no stdin"))
    }
    fn install(&mut self, _: &str, _: &str, _: bool) -> io::Result<StepResult> {
        Err(io::Error::new(ErrorKind::PermissionDenied, "the daemon installs nothing"))
    }
    fn stopping(&mut self) -> io::Result<bool> {
        // A signal goes to the client. Its end stops the command.
        Ok(false)
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn may_fetch(&self) -> MayFetch {
        Arc::new(|_| true)
    }
    #[expect(
        unsafe_code,
        reason = "a new process gets its umask only between its fork and its start"
    )]
    fn ffmpeg(&self) -> io::Result<Command> {
        // The one on the `PATH` of the client.
        let mut command = Command::new("ffmpeg");
        command.env_clear().envs(&self.env.variables).current_dir(&self.env.cwd);
        #[cfg_attr(
            target_os = "linux",
            expect(clippy::useless_conversion, reason = "the type of a mode is `u16` on macOS")
        )]
        let mask = self.umask.try_into().map_err(io::Error::other)?;
        let mask = Mode::from_raw_mode(mask);
        // SAFETY: the function is one system call, and it uses no memory of another thread.
        unsafe {
            command.pre_exec(move || {
                umask(mask);
                Ok(())
            });
        }
        Ok(command)
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        Ok(self.tsc.clone())
    }
}
