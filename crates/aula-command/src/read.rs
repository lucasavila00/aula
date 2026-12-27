//! The parser.

use aula_diagnostic::Diagnostic;

use crate::help::{command_help, command_list};
use crate::table::{COMMANDS, CommandRow, EXPORT_CLOUD_OPTIONS, OPTIONS, OptionRow, PROJECT};
use crate::{Captions, Command, CommandName};

/// What a command line asks for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Line {
    /// A help text.
    Help(String),
    /// The list of the commands, as an error: the command line has nothing to do.
    Nothing(String),
    /// The version of aula.
    Version,
    /// A command to run.
    Run(Command),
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

/// The error of an argument after the last one.
fn no_more(rest: &[String]) -> Result<(), Diagnostic> {
    rest.first().map_or(Ok(()), |extra| Err(wrong(None, format!("unexpected argument {extra}"))))
}

/// Reads the command line: the arguments after `aula`.
///
/// # Errors
///
/// An argument is wrong or missing.
pub fn read(args: &[String]) -> Result<Line, Diagnostic> {
    let Some((first, rest)) = args.split_first() else { return Ok(Line::Nothing(command_list())) };
    match first.as_str() {
        "help" | "--help" | "-h" => {
            let Some((name, more)) = rest.split_first() else {
                return Ok(Line::Help(command_list()));
            };
            no_more(more)?;
            Ok(Line::Help(command_help(named(name)?.name)))
        }
        "--version" | "-V" => {
            no_more(rest)?;
            Ok(Line::Version)
        }
        name => {
            let row = named(name)?;
            if rest.iter().any(|arg| arg == "--help" || arg == "-h") {
                return Ok(Line::Help(command_help(row.name)));
            }
            command(row, rest).map(Line::Run)
        }
    }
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
        let Some(option) = row.rows().iter().chain(OPTIONS).find(|option| option.name == arg)
        else {
            return Err(error(format!("unknown option {arg}")));
        };
        if !row.takes(option) {
            return Err(error(format!("aula {} takes no {arg}", row.name.as_str())));
        }
        if given.contains(&option.name) {
            return Err(error(format!("{arg} is given two times")));
        }
        given.push(option.name);
        let value = match option.value {
            None => String::new(),
            Some(name) => {
                let value = args.next();
                value.ok_or_else(|| error(format!("missing {name} after {arg}")))?.clone()
            }
        };
        set(&mut command, option, value).map_err(|why| error(format!("{arg} {why}")))?;
    }
    if let Some(missing) = row.required.iter().find(|name| !given.contains(name)) {
        return Err(error(format!("missing {missing}")));
    }
    if row.name == CommandName::Build && command.speech_server.is_some() && !command.prebuilt {
        let message = "aula build takes --speech-server only with --prebuilt";
        return Err(error(message.to_owned())
            .hint("add --prebuilt: in a plain site, the browser speaks with the voice of aula"));
    }
    let mut required = row.arguments.iter().filter(|argument| !argument.repeated);
    if let Some(missing) = required.nth(command.positional.len()) {
        return Err(error(format!("missing {}", missing.name)));
    }
    if !row.arguments.iter().any(|argument| argument.repeated)
        && let Some(extra) = command.positional.get(row.arguments.len())
    {
        return Err(error(format!("unexpected argument {extra}")));
    }
    Ok(command)
}

/// Sets `option` of `command` to `value`. The error is why the option does not take it.
fn set(command: &mut Command, option: &OptionRow, value: String) -> Result<(), String> {
    match option.name {
        PROJECT => command.project = Some(value),
        "--video" => command.video = Some(value),
        "--json" => command.json = true,
        "--narrator" => command.narrator = Some(value),
        "--speech-server" => command.speech_server = Some(value),
        "--language" if option.choices.contains(&&*value) => command.language = Some(value),
        "--language" => return Err(not_a_choice(option, &value)),
        "--dry-run" => command.dry_run = true,
        "--no-guides" => command.no_guides = true,
        "--captions" => {
            command.captions = Some(match value.as_str() {
                "picture" => Captions::Picture,
                "track" => Captions::Track,
                "srt" if option.choices.contains(&"srt") => Captions::Srt,
                "off" => Captions::Off,
                _ => return Err(not_a_choice(option, &value)),
            });
        }
        "--resolution" => command.resolution = Some(number(option, &value)?),
        "--fps" => command.fps = Some(number(option, &value)?),
        "--ignore-memory" => command.ignore_memory = true,
        "--base" => command.base = Some(value),
        "--copy-cdn" => command.copy_cdn = true,
        "--prebuilt" => command.prebuilt = true,
        name => unreachable!("{name} has no field"),
    }
    Ok(())
}

/// The number `value` of `option`, which takes only its choices.
fn number(option: &OptionRow, value: &str) -> Result<u32, String> {
    if value.is_empty() || !value.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(format!("{value} is not a number"));
    }
    let known = option.choices.contains(&value).then(|| value.parse().ok()).flatten();
    known.ok_or_else(|| not_a_choice(option, value))
}

fn not_a_choice(option: &OptionRow, value: &str) -> String {
    format!("{value} must be one of {}", option.choices.join(", "))
}

impl CommandRow {
    /// Whether the command works on a project. It then takes `--project`.
    pub(crate) fn has_project(&self) -> bool {
        !matches!(self.name, CommandName::ExportCloud | CommandName::Player)
    }

    /// The options with the texts and the values that they have for the command, in the order of the usage line.
    pub(crate) fn rows(&self) -> &'static [OptionRow] {
        if self.name == CommandName::ExportCloud { EXPORT_CLOUD_OPTIONS } else { OPTIONS }
    }

    fn takes(&self, option: &OptionRow) -> bool {
        self.options.contains(&option.name) || (option.name == PROJECT && self.has_project())
    }
}
