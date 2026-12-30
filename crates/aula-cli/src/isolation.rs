//! `--isolation` and `--cloud`: the process in which a command runs, and what its code reaches.

use std::error::Error;

use aula_runtime::command::CommandName;
use url::Url;

/// The commands that run the code of a video.
const COMMANDS: [&str; 7] = ["check", "timeline", "preview", "speak", "draw", "build", "export"];

/// The command of a server. It is always in the sandbox.
const BUILD_CLOUD: &str = CommandName::BuildCloud.as_str();

const ISOLATION: &str = "--isolation";
const LEVELS: &str = "none, process or sandbox";
const CLOUD: &str = "--cloud";

/// Where a command runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RunsIn {
    /// `--isolation none`: in the daemon that all commands share.
    SharedDaemon,
    /// `--isolation process`: in a daemon of its own.
    OwnDaemon,
    /// `--isolation sandbox`: in a daemon of its own, which gives it only some files and addresses.
    Sandbox,
    /// In the process of the command: it runs no code of a video.
    ThisProcess,
}

/// The options of a command that the program reads itself. The code of a video never sees them.
pub struct Options {
    pub runs_in: RunsIn,
    /// The origin of `--cloud`: the server of the hosted files.
    pub cloud: Option<String>,
}

/// Takes `--isolation <level>` and `--cloud <origin>` out of `args`. Without `--isolation`, the level is `none`.
pub fn take(args: &mut Vec<String>) -> Result<Options, Box<dyn Error>> {
    let command = args.first().cloned().unwrap_or_default();
    let runs_a_video = COMMANDS.contains(&command.as_str());
    let level = value_of(args, ISOLATION, LEVELS)?;
    if level.is_some() && !runs_a_video {
        let why = "is for the commands that run the code of a video";
        return Err(format!("error: {ISOLATION} {why}").into());
    }
    let place = level.as_deref().map_or(Ok(RunsIn::SharedDaemon), place)?;
    let cloud = value_of(args, CLOUD, "an origin, for example https://videos.example.com")?;
    if cloud.is_none() && command == BUILD_CLOUD {
        return Err(format!("error: {BUILD_CLOUD} needs {CLOUD} <origin>").into());
    }
    if cloud.is_some() && !runs_a_video && command != BUILD_CLOUD {
        let why = "is for the commands that run the code of a video";
        return Err(format!("error: {CLOUD} {why}").into());
    }
    if let Some(cloud) = cloud.as_deref().filter(|cloud| !is_origin(cloud)) {
        let takes = "takes an origin, for example https://videos.example.com";
        return Err(format!("error: {CLOUD} {takes}, and it is {cloud}").into());
    }
    let runs_in = match runs_a_video {
        true => place,
        false if command == BUILD_CLOUD => RunsIn::Sandbox,
        false => RunsIn::ThisProcess,
    };
    Ok(Options { runs_in, cloud })
}

/// Takes `<option> <value>` out of `args`: the value. `takes` is what the value is.
fn value_of(
    args: &mut Vec<String>,
    option: &str,
    takes: &str,
) -> Result<Option<String>, Box<dyn Error>> {
    let Some(at) = args.iter().position(|arg| arg == option) else { return Ok(None) };
    args.remove(at);
    if at == args.len() {
        return Err(format!("error: {option} takes {takes}").into());
    }
    let value = args.remove(at);
    if args.iter().any(|arg| arg == option) {
        return Err(format!("error: {option} is given two times").into());
    }
    Ok(Some(value))
}

/// The place of the level `level`.
fn place(level: &str) -> Result<RunsIn, Box<dyn Error>> {
    match level {
        "none" => Ok(RunsIn::SharedDaemon),
        "process" => Ok(RunsIn::OwnDaemon),
        "sandbox" => Ok(RunsIn::Sandbox),
        _ => Err(format!("error: {ISOLATION} takes {LEVELS}, and it is {level}").into()),
    }
}

/// Whether `text` is a scheme, a host and a port, with no path.
fn is_origin(text: &str) -> bool {
    Url::parse(text).is_ok_and(|url| {
        ["http", "https"].contains(&url.scheme()) && url.origin().ascii_serialization() == text
    })
}
