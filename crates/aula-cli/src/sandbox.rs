//! `--isolation sandbox`: a command whose code the person does not trust. A daemon of its own gives it
//! only some files and addresses (`Permissions` of `aula_runtime::daemon`), and this process looks at the time and the memory of that daemon.

use std::error::Error;
use std::sync::mpsc::channel;
use std::thread;
use std::time::Duration;

use aula_runtime::Env;
use aula_runtime::command::Command;
use aula_runtime::daemon::contract::{DaemonRequest, write};
use aula_runtime::daemon::{ComputerSettings, ProcessLimits, watch};

use crate::client::{Connection, Failed, OwnDaemon, Runner, answers, message};

/// The most time of a command. aula-cloud ends a build after the same time.
const TIME: Duration = Duration::from_secs(60 * 60);

/// Runs `command` in the sandbox, and prints its output: the exit code. The person wrote it as `args`. `config` has the
/// settings of the computer, and `env` is the environment of this process.
pub fn run(
    command: Command,
    args: Vec<String>,
    config: &ComputerSettings,
    env: Env,
) -> Result<i32, Box<dyn Error>> {
    // The code reaches this new folder, and not the other temporary files of the person. The drop removes it.
    let temp = tempfile::Builder::new().prefix("aula-").tempdir_in(&env.temp)?;
    let run = message(command, args, config, env)?.in_sandbox(temp.path())?;
    let request = DaemonRequest::Run(Box::new(run));
    let Connection { mut to, mut from, process } = OwnDaemon.connect()?;
    let process = process.ok_or("error: the sandbox has no process")?;
    let (runs, ended) = channel();
    let limits = ProcessLimits { time: Some(TIME), ..ProcessLimits::new(config.max_memory()) };
    let watched = thread::spawn(move || watch(process, limits, &ended));
    // A process that ends early closes the pipe. The answers then say it.
    let _ = write(&mut to, &request);
    let ran = answers(&mut from);
    drop((to, runs));
    let over = watched.join().map_err(|_| "error: the watch of the sandbox ended")??;
    if let Some(over) = over {
        return Err(over.into());
    }
    ran?.map_err(|_| OwnDaemon.error(Failed::Ended).into())
}
