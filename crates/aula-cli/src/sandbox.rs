//! `--isolation sandbox`: a command whose code the person does not trust. A daemon of its own gives it
//! only some files and addresses (`Permissions` of `aula_runtime::daemon`), and this process looks at the time and the memory of that daemon.

use std::collections::BTreeMap;
use std::error::Error;
use std::path::Path;
use std::sync::mpsc::channel;
use std::time::Duration;
use std::{fs, io, thread};

use aula_runtime::command::{Command, CommandName};
use aula_runtime::daemon::contract::{Request, Run, write};
use aula_runtime::daemon::{Config, Limits, watch};
use aula_runtime::{Env, asset_cache, cdn_files};

use crate::client::{Connection, Failed, OwnDaemon, Runner, answers, message};
use crate::environment;

/// The most time of a command. aula-cloud ends a build after the same time.
const TIME: Duration = Duration::from_secs(60 * 60);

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
    let run = Run { sandbox: true, ..message(command, args, cloud, config, env)? };
    let request = Request::Run(Box::new(run));
    let Connection { mut to, mut from, process } = OwnDaemon.connect()?;
    let process = process.ok_or("error: the sandbox has no process")?;
    let (runs, ended) = channel();
    let limits = Limits { time: Some(TIME), ..Limits::new(config.max_memory()) };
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

/// The path of `folder` with no link in it. It makes the folder when it is not there.
fn real(folder: &Path) -> io::Result<String> {
    fs::create_dir_all(folder)?;
    Ok(fs::canonicalize(folder)?.to_string_lossy().into_owned())
}
