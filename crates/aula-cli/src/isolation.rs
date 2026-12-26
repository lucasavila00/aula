//! `--isolation`: the process in which a command that runs the code of a video runs.

use std::collections::BTreeMap;
use std::error::Error;

/// The commands that run the code of a video.
const COMMANDS: [&str; 7] = ["check", "timeline", "preview", "draw", "build", "export", "mix"];

const OPTION: &str = "--isolation";
const VARIABLE: &str = "AULA_ISOLATION";

/// The level of a command.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Isolation {
    /// The command runs in the daemon, which all commands share.
    None,
    /// The command runs in a process of its own, which ends with it.
    Process,
}

/// Takes `--isolation <level>` out of `args`: the level of the command. Without the option, `AULA_ISOLATION` gives it.
/// The answer is `None` when the command runs no code of a video: it runs in this process.
pub fn take(
    args: &mut Vec<String>,
    variables: &BTreeMap<String, String>,
) -> Result<Option<Isolation>, Box<dyn Error>> {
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
        given = Some(level(OPTION, &args.remove(at))?);
    }
    let help = args.iter().any(|arg| arg == "--help" || arg == "-h");
    if !runs_a_video || help {
        return Ok(None);
    }
    match (given, variables.get(VARIABLE)) {
        (Some(level), _) => Ok(Some(level)),
        (None, Some(word)) => Ok(Some(level(VARIABLE, word)?)),
        (None, None) => Ok(Some(Isolation::None)),
    }
}

/// The level with the name `word`, which is the value of `from`.
fn level(from: &str, word: &str) -> Result<Isolation, Box<dyn Error>> {
    match word {
        "none" => Ok(Isolation::None),
        "process" => Ok(Isolation::Process),
        _ => Err(format!("error: {from} takes none or process, and it is {word}").into()),
    }
}
