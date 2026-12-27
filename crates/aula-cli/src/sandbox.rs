//! `--isolation sandbox`: a command whose code the person does not trust. A daemon of its own gives it
//! only some files and addresses (`Permissions` of `aula-daemon`), and this process looks at the time and the memory of that daemon.

use std::collections::BTreeMap;
use std::error::Error;
use std::io::Write as _;
use std::path::Path;
use std::sync::mpsc::channel;
use std::{fs, io, thread};

use aula_command::{BuildStep, Command, CommandName};
use aula_contract::{SAVE_LINE, SPEAK_LINE};
use aula_daemon::{Config, Limits, watch};
use aula_daemon_contract::{Request, Run, write};
use aula_runtime::{Env, asset_cache, cdn_files};

use crate::client::{Connection, Failed, OwnDaemon, Runner, answers, message};
use crate::environment;

/// Runs `command` in the sandbox, and prints its output: the exit code. The person wrote it as `args`. `cloud` is the
/// origin of `--cloud`, and `config` has the settings of the computer.
pub fn run(
    mut command: Command,
    args: Vec<String>,
    cloud: Option<String>,
    config: &Config,
) -> Result<i32, Box<dyn Error>> {
    let env = environment()?;
    // The code reaches this new folder, and not the other temporary files of the person. The drop removes it.
    let temp = tempfile::Builder::new().prefix("aula-").tempdir()?;
    let cache = real(&asset_cache(&env.home, &env.variables))?;
    if command.name == CommandName::BuildCloud
        && let Some(out) = command.positional.first_mut()
    {
        *out = real(Path::new(out))?;
    }
    let env = Env {
        temp: real(temp.path())?,
        // The code gets no other variable of the person.
        variables: BTreeMap::from([("AULA_CACHE".to_owned(), cache)]),
        ..env
    };
    fs::create_dir_all(cdn_files(&env))?;
    let max_memory = config.max_memory(true);
    let run = Run { sandbox: true, max_memory, ..message(command, args, cloud, config, env)? };
    let request = Request::Run(Box::new(run));
    let Connection { mut to, mut from, process } = OwnDaemon.connect()?;
    let process = process.ok_or("error: the sandbox has no process")?;
    let (clock, messages) = channel();
    let limits = Limits::new(max_memory.unwrap_or(u64::MAX));
    let watched = thread::spawn(move || watch(process, limits, &messages));
    // A process that ends early closes the pipe. The answers then say it.
    let _ = write(&mut to, &request);
    let ran = answers(&mut from, |step| {
        let (most, line) = match step {
            BuildStep::Check => (Some(limits.time), None),
            // It waits for the speech server.
            BuildStep::Speak => (None, Some(SPEAK_LINE)),
            BuildStep::Save => (Some(limits.time), Some(SAVE_LINE)),
        };
        if let Some(line) = line {
            // As for a line of the command: an output that is closed is no error of the build.
            let _ = writeln!(io::stdout(), "{line}");
        }
        // An error: the watch ended the process, and gives the reason below.
        let _ = clock.send(most);
    });
    drop((to, clock));
    let over = watched.join().map_err(|_| "error: the watch of the sandbox ended")??;
    if let Some(over) = over {
        return Err(over.into());
    }
    ran?.map_err(|_| OwnDaemon.error(Failed::Ended).into())
}

/// The path of `folder` with no link in it. It makes the folder when it is not there.
fn real(folder: &Path) -> io::Result<String> {
    fs::create_dir_all(folder)?;
    Ok(fs::canonicalize(folder)?.to_string_lossy().into_owned())
}
