//! The parser.

use aula_diagnostic::Diagnostic;

use super::help::{command_help, command_list};
use super::table::{CLOUD, COMMANDS, CommandRow, Count, ISOLATION, OPTIONS, OptionRow, PROJECT};
use super::{Command, CommandName, ExportCaptions, Isolation};
use url::Url;

/// What a command line asks for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CommandLine {
    /// A help text.
    Help(String),
    /// The list of the commands, as an error: the command line has nothing to do.
    Nothing(String),
    /// The version of aula.
    Version,
    /// A command to run.
    Run(Box<Command>),
    /// `aula --commit`: the commit that the program is made from.
    Commit,
    /// `aula --host <function>`: a call of a function of the host.
    Host(String),
    /// `aula daemon run --once`: a daemon for one command.
    DaemonOnce,
    /// `aula daemon run <socket> <max memory>`: the daemon.
    Daemon {
        /// The path of its socket.
        socket: String,
        /// The most memory of its work, in bytes.
        max_memory: u64,
    },
}

/// An argument error, with the hint of `row`, or of `aula` for a command line with no known command.
fn wrong(row: Option<&CommandRow>, message: String) -> Diagnostic {
    let command = row.map(|row| format!(" {}", row.name.as_str())).unwrap_or_default();
    Diagnostic::error(message).code("wrong-argument").hint(format!("run `aula{command} --help`"))
}

/// The row of the command that the person calls `name`.
fn named(name: &str) -> Result<&'static CommandRow, Diagnostic> {
    COMMANDS.iter().find(|row| row.name.as_str() == name).ok_or_else(|| {
        let what = if name.starts_with('-') { "option" } else { "command" };
        wrong(None, format!("unknown {what} {name}"))
    })
}

/// The error of an argument `rest` of `row` after the last one.
fn no_more(row: Option<&CommandRow>, rest: &[String]) -> Result<(), Diagnostic> {
    rest.first().map_or(Ok(()), |extra| Err(wrong(row, format!("unexpected argument {extra}"))))
}

/// The error of the argument `what` of `row`, which is not there.
fn missing(row: Option<&CommandRow>, what: &str) -> Diagnostic {
    wrong(row, format!("missing {what}"))
}

/// Reads the command line: the arguments after `aula`.
///
/// # Errors
///
/// An argument is wrong or missing.
pub fn read(args: &[String]) -> Result<CommandLine, Diagnostic> {
    let Some((first, rest)) = args.split_first() else {
        return Ok(CommandLine::Nothing(command_list()));
    };
    match first.as_str() {
        "help" | "--help" | "-h" => {
            let Some((name, more)) = rest.split_first() else {
                return Ok(CommandLine::Help(command_list()));
            };
            no_more(None, more)?;
            Ok(CommandLine::Help(command_help(named(name)?.name)))
        }
        "--version" | "-V" => {
            no_more(None, rest)?;
            Ok(CommandLine::Version)
        }
        "--commit" => {
            no_more(None, rest)?;
            Ok(CommandLine::Commit)
        }
        "--host" => {
            let (function, more) =
                rest.split_first().ok_or_else(|| missing(None, "<function> after --host"))?;
            no_more(None, more)?;
            Ok(CommandLine::Host(function.clone()))
        }
        name => {
            let row = named(name)?;
            if rest.iter().any(|arg| arg == "--help" || arg == "-h") {
                return Ok(CommandLine::Help(command_help(row.name)));
            }
            if let (CommandName::Daemon, Some((action, rest))) = (row.name, rest.split_first())
                && action == "run"
            {
                return daemon_run(row, rest);
            }
            command(row, rest).map(|command| CommandLine::Run(Box::new(command)))
        }
    }
}

/// Reads the arguments `args` of `aula daemon run`.
fn daemon_run(row: &CommandRow, args: &[String]) -> Result<CommandLine, Diagnostic> {
    let row = Some(row);
    let (socket, rest) = args.split_first().ok_or_else(|| missing(row, "<socket>"))?;
    if socket == "--once" {
        no_more(row, rest)?;
        return Ok(CommandLine::DaemonOnce);
    }
    let (max_memory, rest) = rest.split_first().ok_or_else(|| missing(row, "<max memory>"))?;
    no_more(row, rest)?;
    let max_memory = max_memory.parse().map_err(|_| {
        wrong(row, format!("<max memory> takes a number of bytes, and it is {max_memory}"))
    })?;
    Ok(CommandLine::Daemon { socket: socket.clone(), max_memory })
}

/// Reads the arguments `args` of the command `row`.
fn command(row: &'static CommandRow, args: &[String]) -> Result<Command, Diagnostic> {
    let error = |message: String| wrong(Some(row), message);
    let mut command = Command::new(row.name);
    let mut given: Vec<&str> = Vec::new();
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        if !arg.starts_with('-') || arg == "-" {
            command.positional.push(arg.clone());
            continue;
        }
        let Some(option) = OPTIONS.iter().find(|option| option.name == arg) else {
            return Err(error(format!("unknown option {arg}")));
        };
        if !row.takes(option) {
            return Err(error(format!("aula {} takes no {arg}", row.name.as_str())));
        }
        if given.contains(&option.name) && !row.repeated.contains(&option.name) {
            return Err(error(format!("{arg} is given two times")));
        }
        given.push(option.name);
        let value = match option.value {
            None => String::new(),
            Some(name) => {
                let value = args.next();
                value.ok_or_else(|| missing(Some(row), &format!("{name} after {arg}")))?.clone()
            }
        };
        set(&mut command, option, value).map_err(|why| error(format!("{arg} {why}")))?;
    }
    if let Some(name) = row.required.iter().find(|name| !given.contains(name)) {
        return Err(missing(Some(row), name));
    }
    if row.name == CommandName::Build && command.speech_server.is_some() && !command.prebuilt {
        let message = "aula build takes --speech-server only with --prebuilt";
        return Err(error(message.to_owned())
            .hint("add --prebuilt: in a plain site, the browser speaks with the voice of aula"));
    }
    if command.words && command.json {
        return Err(error("aula timeline takes --words or --json, not the two".to_owned())
            .hint("remove one: --words prints only the spoken words"));
    }
    match row.name {
        CommandName::Speak => of_text(&command).map_err(|(why, fix)| error(why).hint(fix))?,
        CommandName::Music => of_files(&command).map_err(|(why, fix)| error(why).hint(fix))?,
        _ => {}
    }
    let mut required = row.arguments.iter().filter(|argument| argument.count == Count::One);
    if let Some(argument) = required.nth(command.positional.len()) {
        return Err(missing(Some(row), argument.name));
    }
    if !row.arguments.iter().any(|argument| argument.count == Count::Any) {
        no_more(Some(row), command.positional.get(row.arguments.len()..).unwrap_or_default())?;
    }
    if row.name == CommandName::Daemon
        && let [action] = &*command.positional
        && !["status", "stop"].contains(&&**action)
    {
        return Err(error(format!("aula daemon takes status or stop, and it is {action}")));
    }
    Ok(command)
}

/// The error of `aula speak --text` with sentences of a video, and its fix.
fn of_text(command: &Command) -> Result<(), (String, &'static str)> {
    if command.text.is_none() {
        return Ok(());
    }
    let of_video = match (&command.video, command.positional.get(1)) {
        (Some(video), _) => format!("--video {video}"),
        (None, Some(target)) => format!("the chapter {target}"),
        (None, None) => return Ok(()),
    };
    Err((
        format!("aula speak takes --text or a video, and this command has --text and {of_video}"),
        "remove --text to speak the video, or remove --video and the chapters to speak the phrase",
    ))
}

/// The error of an option of `aula music` that is only for the files, with no folder for them, and its fix.
fn of_files(command: &Command) -> Result<(), (String, &'static str)> {
    let option = match (&command.track, command.seeds.first()) {
        _ if !command.positional.is_empty() => return Ok(()),
        (Some(track), _) => format!("--track {track}"),
        (None, Some(seed)) => format!("--seed {seed}"),
        (None, None) => return Ok(()),
    };
    Err((
        format!("aula music takes {option} only with <out>, the folder of the sounds"),
        "add the folder, for example aula music ../music, or remove the option to list the tracks",
    ))
}

/// Sets `option` of `command` to `value`. The error is why the option does not take it.
fn set(command: &mut Command, option: &OptionRow, value: String) -> Result<(), String> {
    match option.name {
        PROJECT => command.project = Some(value),
        "--video" => command.video = Some(value),
        "--json" => command.json = true,
        "--words" => command.words = true,
        "--text" => command.text = Some(value),
        "--narrator" => command.narrators.push(value),
        "--track" => command.track = Some(value),
        "--seed" => command.seeds.push(value),
        "--speech-server" => command.speech_server = Some(value),
        "--dry-run" => command.dry_run = true,
        "--no-guides" => command.no_guides = true,
        "--captions" => {
            command.captions = Some(match value.as_str() {
                "picture" => ExportCaptions::Picture,
                "track" => ExportCaptions::Track,
                "srt" if option.choices.contains(&"srt") => ExportCaptions::Srt,
                "off" => ExportCaptions::Off,
                _ => return Err(not_a_choice(option, &value)),
            });
        }
        "--resolution" => command.resolution = Some(number(option, &value)?),
        "--fps" => command.fps = Some(number(option, &value)?),
        "--ignore-memory" => command.ignore_memory = true,
        "--base" => command.base = Some(value),
        "--copy-cdn" => command.copy_cdn = true,
        "--prebuilt" => command.prebuilt = true,
        ISOLATION => {
            command.isolation = Some(match value.as_str() {
                "none" => Isolation::None,
                "process" => Isolation::Process,
                "sandbox" => Isolation::Sandbox,
                _ => return Err(not_a_choice(option, &value)),
            });
        }
        CLOUD if is_origin(&value) => command.cloud = Some(value),
        CLOUD => {
            let takes = "takes an origin, for example https://videos.example.com";
            return Err(format!("{takes}, and it is {value}"));
        }
        name => unreachable!("{name} has no field"),
    }
    Ok(())
}

/// Whether `text` is a scheme, a host and a port, with no path.
fn is_origin(text: &str) -> bool {
    Url::parse(text).is_ok_and(|url| {
        ["http", "https"].contains(&url.scheme()) && url.origin().ascii_serialization() == text
    })
}

/// The number `value` of `option`, which takes only its choices.
fn number(option: &OptionRow, value: &str) -> Result<u32, String> {
    let known = option.choices.contains(&value).then(|| value.parse().ok()).flatten();
    known.ok_or_else(|| not_a_choice(option, value))
}

fn not_a_choice(option: &OptionRow, value: &str) -> String {
    format!("{value} must be one of {}", option.choices.join(", "))
}

impl CommandRow {
    /// Whether many commands take `option`, and this one too. Only its help says so, not its usage line.
    pub(crate) fn shares(&self, option: &OptionRow) -> bool {
        use CommandName::{Daemon, ExportCloud, Install, Music, Player};
        match option.name {
            PROJECT => !matches!(self.name, ExportCloud | Music | Player | Daemon),
            // `aula build-cloud` always runs in the sandbox, and it needs `--cloud`.
            ISOLATION | CLOUD => !matches!(
                self.name,
                Install | CommandName::BuildCloud | ExportCloud | Music | Player | Daemon
            ),
            _ => false,
        }
    }

    fn takes(&self, option: &OptionRow) -> bool {
        self.options.contains(&option.name) || self.shares(option)
    }
}
