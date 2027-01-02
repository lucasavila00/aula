//! The environment of a command. Only this module reads a path from an environment variable: each path that it gives is
//! absolute, because the daemon has another current folder.

use std::collections::BTreeMap;
use std::env;
use std::ffi::OsString;
use std::io::{self, ErrorKind, IsTerminal};
use std::path::{Path, PathBuf};

use aula_cdn::asset_cache;
use aula_check::project_rules::paths::resolve;
use aula_runtime::Env;
use rustix::process::geteuid;

/// The environment of this process. A variable with an empty value is as one that is not there.
pub fn environment() -> io::Result<Env> {
    let text = |text: OsString| text.to_string_lossy().into_owned();
    let cwd = text(env::current_dir()?.into());
    let variables: BTreeMap<_, _> =
        env::vars_os().map(|(name, value)| (text(name), text(value))).collect();
    let path = |name| {
        let path = variables.get(name).filter(|path| !path.is_empty())?;
        Some(PathBuf::from(resolve(&cwd, path)))
    };
    let home = path("HOME")
        .or_else(env::home_dir)
        .ok_or_else(|| io::Error::new(ErrorKind::NotFound, "the person has no home folder"))?;
    let cache = asset_cache(variables.get("AULA_CACHE").map(Into::into), &home);
    let settings = xdg(&variables, "XDG_CONFIG_HOME").unwrap_or_else(|| home.join(".config"));
    let temp = path("TMPDIR").unwrap_or_else(|| "/tmp".into());
    Ok(Env {
        temp: text(temp.into()),
        cache: PathBuf::from(resolve(&cwd, &text(cache.into()))),
        config: settings.join("aula/config.jsonc"),
        extra_certificates: path("NODE_EXTRA_CA_CERTS"),
        terminal: io::stderr().is_terminal(),
        cwd,
        variables,
    })
}

/// The folder of the variable `name` of XDG. By the rule of XDG, a path that is not absolute does not count.
fn xdg(variables: &BTreeMap<String, String>, name: &str) -> Option<PathBuf> {
    variables.get(name).map(PathBuf::from).filter(|folder| folder.is_absolute())
}

/// The folder of the sockets of this user: `$XDG_RUNTIME_DIR/aula`, or `aula-<user id>` in the folder of the temporary files.
pub fn socket_folder(env: &Env) -> PathBuf {
    match xdg(&env.variables, "XDG_RUNTIME_DIR") {
        Some(runtime) => runtime.join("aula"),
        None => Path::new(&env.temp).join(format!("aula-{}", geteuid().as_raw())),
    }
}
