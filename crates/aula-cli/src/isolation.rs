//! `--isolation`: the process in which a command that runs the code of a video runs.

use std::collections::BTreeMap;
use std::error::Error;

/// The commands that run the code of a video.
const COMMANDS: [&str; 7] = ["check", "timeline", "preview", "draw", "build", "export", "mix"];

const OPTION: &str = "--isolation";

/// Where a command runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RunsIn {
    /// `--isolation none`: in the daemon that all commands share.
    SharedDaemon,
    /// `--isolation process`: in a daemon of its own.
    OwnDaemon,
    /// In the process of the command: it runs no code of a video.
    ThisProcess,
}

/// Takes `--isolation <level>` out of `args`: where the command runs. Without the option, the level is `none`.
pub fn take(
    args: &mut Vec<String>,
    variables: &BTreeMap<String, String>,
) -> Result<RunsIn, Box<dyn Error>> {
    let runs_a_video = args.first().is_some_and(|first| COMMANDS.contains(&first.as_str()));
    let mut given = None;
    while let Some(at) = args.iter().position(|arg| arg == OPTION) {
        if !runs_a_video {
            let why = "is for the commands that run the code of a video";
            return Err(format!("error: {OPTION} {why}").into());
        }
        if given.is_some() {
            return Err(format!("error: {OPTION} is given two times").into());
        }
        args.remove(at);
        if at == args.len() {
            return Err(format!("error: {OPTION} takes none or process").into());
        }
        given = Some(place(&args.remove(at))?);
    }
    let help = args.iter().any(|arg| arg == "--help" || arg == "-h");
    if !runs_a_video || help {
        return Ok(RunsIn::ThisProcess);
    }
    // Two builds of a server share no process.
    if variables.contains_key("AULA_SERVER") {
        return Ok(RunsIn::OwnDaemon);
    }
    Ok(given.unwrap_or(RunsIn::SharedDaemon))
}

/// The place of the level `level`.
fn place(level: &str) -> Result<RunsIn, Box<dyn Error>> {
    match level {
        "none" => Ok(RunsIn::SharedDaemon),
        "process" => Ok(RunsIn::OwnDaemon),
        _ => Err(format!("error: {OPTION} takes none or process, and it is {level}").into()),
    }
}
