//! `--isolation sandbox`: a command whose code the person does not trust. A daemon of its own gives it
//! only some files and addresses (`Permissions` of `aula-daemon`), and this process looks at the time and the memory of that daemon.

use std::collections::BTreeMap;
use std::error::Error;
use std::path::{Path, PathBuf};
use std::sync::mpsc::channel;
use std::{fs, io, thread};

use aula_daemon::{SANDBOX, watch};
use aula_daemon_contract::{Request, Run, write};
use aula_runtime::Env;

use crate::client::{Connection, Failed, OwnDaemon, Runner, answers, message};
use crate::environment;

/// The variable with the folder of the hosted files that aula keeps.
const CACHE: &str = "AULA_CACHE";

/// Runs `aula <args>` in the sandbox, and prints its output: the exit code. `cloud` is the origin of `--cloud`.
pub fn run(args: Vec<String>, cloud: Option<String>) -> Result<i32, Box<dyn Error>> {
    let env = environment()?;
    // The code reaches this new folder, and not the other temporary files of the person. The drop removes it.
    let temp = tempfile::Builder::new().prefix("aula-").tempdir()?;
    let cache = real(&cache_of(&env))?;
    let env = Env {
        temp: real(temp.path())?,
        // The code gets no other variable of the person.
        variables: BTreeMap::from([(CACHE.to_owned(), cache)]),
        ..env
    };
    let request = Request::Run(Run { sandbox: true, ..message(args, cloud, env)? });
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

/// The folder of the hosted files, as `assetCache` of `packages/aula-voice/src/program.ts` finds it.
fn cache_of(env: &Env) -> PathBuf {
    match env.variables.get(CACHE) {
        Some(cache) => PathBuf::from(cache),
        None => Path::new(&env.home).join(".cache/aula/assets"),
    }
}

/// The path of `folder` with no link in it. It makes the folder when it is not there.
fn real(folder: &Path) -> io::Result<String> {
    fs::create_dir_all(folder)?;
    Ok(fs::canonicalize(folder)?.to_string_lossy().into_owned())
}
