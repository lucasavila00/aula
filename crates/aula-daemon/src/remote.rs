//! What the code of a command can do outside its isolate: it has the environment of its client, and writes to it.

use std::io;
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;

use aula_command::{BuildStep, CommandName};
use aula_daemon_contract::{Answer, Run, Stream};
use aula_runtime::{Disk, Env, Files, FreeMemory, Host, MayFetch};
use rustix::fs::Mode;
use rustix::process::umask;

use crate::commands::{Commands, Writer, answer};
use crate::permissions::refused;
use crate::{Permissions, SANDBOX, machine};

/// The host of one command.
pub struct Remote {
    env: Env,
    umask: u32,
    stdin: Option<String>,
    client: Writer,
    files: Arc<dyn Files>,
    own_files: Arc<dyn Files>,
    tsc: PathBuf,
    /// Those of a command whose code the person does not trust.
    permissions: Option<Permissions>,
}

/// The host of the command `run` of `client`, and the memory of its computer: all that the command has from its client is
/// here.
pub fn of(commands: &Commands, run: Run, client: Writer) -> io::Result<(Remote, u64)> {
    let permissions = run.sandbox.then(|| {
        let origin = run.cloud.clone().unwrap_or_else(|| aula_cdn::HOSTED_ORIGIN.to_owned());
        Permissions { origins: vec![origin], memory: SANDBOX.memory }
    });
    // The sandbox of the client gives its real path.
    let out =
        run.command.positional.first().filter(|_| run.command.name == CommandName::BuildCloud);
    let out = out.map(PathBuf::from);
    let env = Env {
        cwd: run.cwd,
        home: run.home,
        temp: run.temp,
        cores: machine::cores()?,
        terminal: run.terminal,
        variables: run.variables,
        cloud: run.cloud,
    };
    let (files, own_files): (Arc<dyn Files>, Arc<dyn Files>) = match &permissions {
        Some(_) => (Permissions::files(&env)?, Permissions::own_files(&env, out.as_deref())?),
        None => {
            let disk = Arc::new(Disk { umask: run.umask });
            (Arc::clone(&disk) as _, disk)
        }
    };
    let computer = machine::most_memory();
    let memory =
        permissions.as_ref().map_or(computer, |permissions| permissions.memory.min(computer));
    let remote = Remote {
        env,
        umask: run.umask,
        stdin: run.stdin,
        client,
        files: (commands.files)(files),
        own_files,
        tsc: commands.program.with_file_name("typescript").join("tsc"),
        permissions,
    };
    Ok((remote, memory))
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
        match &self.permissions {
            Some(permissions) => permissions.free_memory(),
            None => Arc::new(machine::free_memory),
        }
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
    fn begins(&mut self, step: BuildStep) -> io::Result<()> {
        // As for a text: a client that is gone is no error of the command.
        let _ = answer(&self.client, &Answer::Step(step));
        Ok(())
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn own_files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.own_files)
    }
    fn may_fetch(&self) -> MayFetch {
        match &self.permissions {
            Some(permissions) => permissions.may_fetch(),
            None => Arc::new(|_| Ok(())),
        }
    }
    #[expect(
        unsafe_code,
        reason = "a new process gets its umask only between its fork and its start"
    )]
    fn ffmpeg(&self) -> io::Result<Command> {
        if self.permissions.is_some() {
            let why = "a command with --isolation sandbox starts no other program (ffmpeg)";
            return Err(refused(why));
        }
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
