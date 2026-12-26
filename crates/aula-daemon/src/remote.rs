//! What the code of a command can do outside its isolate: it has the environment of its client, and writes to it.

use std::io::{self, ErrorKind};
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;

use aula_daemon_contract::{Answer, Output, Run, write};
use aula_install::StepResult;
use aula_runtime::{Env, Files, Host, MayFetch};

use crate::machine;

/// The host of one command.
pub struct Remote {
    pub env: Env,
    pub stdin: Option<String>,
    pub client: UnixStream,
    pub files: Arc<dyn Files>,
    pub tsc: PathBuf,
}

impl Remote {
    /// The environment of the command `run`, on a computer with `cores` cores.
    pub fn env_of(run: &Run, cores: u32) -> Env {
        Env {
            cwd: run.cwd.clone(),
            home: run.home.clone(),
            temp: run.temp.clone(),
            cores,
            terminal: run.terminal,
            variables: run.variables.clone(),
            cloud: None,
        }
    }

    /// Gives `text` to the client. An error is no error of the command: the client is gone, and the daemon stops the
    /// command.
    fn write(&mut self, to: Output, text: &str) {
        let _ = write(&mut self.client, &Answer::Output { to, text: text.to_owned() });
    }
}

impl Host for Remote {
    fn env(&self) -> Env {
        self.env.clone()
    }
    fn free_memory(&self) -> u64 {
        machine::free_memory()
    }
    fn stdout(&mut self, text: &str) -> io::Result<()> {
        self.write(Output::Stdout, text);
        Ok(())
    }
    fn stderr(&mut self, text: &str) -> io::Result<()> {
        self.write(Output::Stderr, text);
        Ok(())
    }
    fn stdin(&mut self) -> io::Result<String> {
        self.stdin.clone().ok_or_else(|| io::Error::other("the client sent no stdin"))
    }
    fn install(&mut self, _: &str, _: &str, _: bool) -> io::Result<StepResult> {
        Err(io::Error::new(ErrorKind::PermissionDenied, "the aula daemon does not install aula"))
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
    fn ffmpeg(&self) -> io::Result<Command> {
        // The one on the `PATH` of the client.
        let mut command = Command::new("ffmpeg");
        command.env_clear().envs(&self.env.variables).current_dir(&self.env.cwd);
        Ok(command)
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        Ok(self.tsc.clone())
    }
}
