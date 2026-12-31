//! What the code of a command can do outside its isolate: it has the environment of its client, and writes to it.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::{env, io};

use crate::command::CommandName;
use crate::{Disk, Env, Files, Host, MayFetch, StartFfmpeg};
use cached_dag::machine;
use rustix::fs::{Access, access};

use crate::daemon::commands::{Commands, Writer, answer};
use crate::daemon::contract::{Answer, Run, Stream};
use crate::daemon::permissions::Permissions;
use crate::daemon::permissions::refused;
use crate::hosted::hosted_origin;

/// The host of one command.
pub struct Remote {
    env: Env,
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
    // The sandbox of the client gives its real path.
    let out =
        run.command.positional.first().filter(|_| run.command.name == CommandName::BuildCloud);
    let out = out.map(PathBuf::from);
    let env = Env {
        cwd: run.cwd,
        temp: run.temp,
        cache: run.cache,
        config: run.config,
        extra_certificates: run.extra_certificates,
        terminal: run.terminal,
        variables: run.variables,
        cloud: run.command.cloud,
    };
    let permissions =
        run.sandbox.then(|| Permissions { origins: vec![hosted_origin(&env).to_owned()] });
    let (files, own_files): (Arc<dyn Files>, Arc<dyn Files>) = match &permissions {
        Some(_) => (Permissions::files(&env)?, Permissions::own_files(&env, out.as_deref())?),
        None => {
            let disk = Arc::new(Disk { umask: run.umask });
            (Arc::clone(&disk) as _, disk)
        }
    };
    let memory = machine::most_memory();
    let remote = Remote {
        env,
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
    fn ffmpeg(&self) -> StartFfmpeg {
        if self.permissions.is_some() {
            let why = "a command with --isolation sandbox starts no other program (ffmpeg)";
            return Arc::new(|| Err(refused(why)));
        }
        let env = self.env.clone();
        Arc::new(move || start_ffmpeg(&env))
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        Ok(self.tsc.clone())
    }
}

/// The command of the ffmpeg on the `PATH` of the client.
///
/// It has the whole path of the program, and no `pre_exec`: with them, `std` starts a program with `posix_spawn`. Else it copies the
/// memory tables of this process with `fork`, which takes half a second when the process has 7 GB.
fn start_ffmpeg(env: &Env) -> io::Result<Command> {
    let path = env.variables.get("PATH").ok_or(io::ErrorKind::NotFound)?;
    let mut files =
        env::split_paths(path).map(|folder| Path::new(&env.cwd).join(folder).join("ffmpeg"));
    let runs = |file: &PathBuf| file.is_file() && access(file, Access::EXEC_OK).is_ok();
    let mut command = Command::new(files.find(runs).ok_or(io::ErrorKind::NotFound)?);
    command.env_clear().envs(&env.variables).current_dir(&env.cwd);
    Ok(command)
}
