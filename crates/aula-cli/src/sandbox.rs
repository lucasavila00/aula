//! `--isolation sandbox`: a command whose code the person does not trust. A daemon of its own gives it
//! only some files and addresses (`Permissions` of `aula-daemon`), and this process looks at the time and the memory of that daemon.

use std::collections::BTreeMap;
use std::error::Error;
use std::path::Path;
use std::sync::mpsc::channel;
use std::{fs, io, thread};

use aula_command::Command;
use aula_daemon::{SANDBOX, watch};
use aula_daemon_contract::{Request, Run, write};
use aula_runtime::{Env, asset_cache};

use crate::client::{Connection, Failed, OwnDaemon, Runner, answers, message};
use crate::environment;

/// Runs `command` in the sandbox, and prints its output: the exit code. The person wrote it as `args`. `cloud` is the
/// origin of `--cloud`.
pub fn run(
    command: Command,
    args: Vec<String>,
    cloud: Option<String>,
) -> Result<i32, Box<dyn Error>> {
    let env = environment()?;
    // The code reaches this new folder, and not the other temporary files of the person. The drop removes it.
    let temp = tempfile::Builder::new().prefix("aula-").tempdir()?;
    let cache = real(&asset_cache(&env))?;
    let env = Env {
        temp: real(temp.path())?,
        // The code gets no other variable of the person.
        variables: BTreeMap::from([("AULA_CACHE".to_owned(), cache)]),
        ..env
    };
    let run = Run { sandbox: true, ..message(command, args, cloud, env)? };
    let request = Request::Run(Box::new(run));
    let Connection { mut to, mut from, process } = OwnDaemon.connect()?;
    let process = process.ok_or("error: the sandbox has no process")?;
    let (running, ended) = channel();
    let watched = thread::spawn(move || watch(process, SANDBOX, &ended));
    // A process that ends early closes the pipe. The answers then say it.
    let _ = write(&mut to, &request);
    let ran = answers(&mut from);
    drop((to, running));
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
