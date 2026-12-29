//! The help: the list of the commands, and the text of each command.

use std::iter;

use crate::CommandName;
use crate::table::{
    Argument, CLOUD, COMMANDS, CommandRow, Count, ISOLATION, OPTIONS, OptionRow, PROJECT,
};

const WIDTH: usize = 80;

const EXIT: &str = "Errors make the exit code 1. Warnings do not change it.";

/// The row of the command `name`.
fn row_of(name: CommandName) -> &'static CommandRow {
    COMMANDS.iter().find(|row| row.name == name).expect("each command has a row")
}

/// An option with the name of its value: `--video <id>`.
fn with_value(option: &OptionRow) -> String {
    option.value.map_or_else(|| option.name.to_owned(), |value| format!("{} {value}", option.name))
}

/// `aula check [<chapter> ...] [--video <id>] …`.
fn usage_line(row: &CommandRow) -> String {
    let argument = |argument: &Argument| match argument.count {
        Count::Any => format!("[{} ...]", argument.name),
        Count::Optional => format!("[{}]", argument.name),
        Count::One => argument.name.to_owned(),
    };
    let options = OPTIONS.iter().filter(|option| row.options.contains(&option.name));
    let option = |option: &OptionRow| match row.required.contains(&option.name) {
        true => with_value(option),
        false if row.repeated.contains(&option.name) => format!("[{} ...]", with_value(option)),
        false => format!("[{}]", with_value(option)),
    };
    // The program reads this one.
    let cloud = (row.name == CommandName::BuildCloud).then(|| CLOUD.0.to_owned());
    ["aula".to_owned(), row.name.as_str().to_owned()]
        .into_iter()
        .chain(row.arguments.iter().map(argument))
        .chain(options.map(option))
        .chain(cloud)
        .collect::<Vec<_>>()
        .join(" ")
}

/// `text` in lines of at most `width` characters. A longer word stays whole.
fn wrap(text: &str, width: usize) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for word in text.split(' ') {
        match lines.last_mut() {
            Some(line) if line.chars().count() + 1 + word.chars().count() <= width => {
                line.push(' ');
                line.push_str(word);
            }
            _ => lines.push(word.to_owned()),
        }
    }
    lines
}

/// Two columns: each name, and its text after the widest name.
fn columns(rows: &[(String, &str)]) -> Vec<String> {
    let at = rows.iter().map(|(name, _)| name.chars().count()).max().unwrap_or_default() + 4;
    let lines = rows.iter().flat_map(|(name, about)| {
        let names = iter::once(name.as_str()).chain(iter::repeat(""));
        names.zip(wrap(about, WIDTH - at)).map(|(name, text)| format!("  {name:0$}{text}", at - 2))
    });
    lines.collect()
}

/// The help of the command `name`: its usage line, its text, its arguments and its options.
#[must_use]
pub fn command_help(name: CommandName) -> String {
    let row = row_of(name);
    let mut lines = vec![usage_line(row), String::new()];
    lines.extend(wrap(row.description, WIDTH));
    lines.push(String::new());
    if !row.arguments.is_empty() {
        lines.push("Arguments:".to_owned());
        let rows = row.arguments.iter().map(|argument| (argument.name.to_owned(), argument.about));
        lines.extend(columns(&rows.collect::<Vec<_>>()));
    }
    let own = OPTIONS.iter().filter(|option| row.options.contains(&option.name));
    let project = OPTIONS.iter().filter(|option| option.name == PROJECT && row.has_project());
    let mut options: Vec<_> =
        own.chain(project).map(|option| (with_value(option), option.about)).collect();
    let program: &[(&str, &str)] = match name {
        CommandName::Install
        | CommandName::Music
        | CommandName::ExportCloud
        | CommandName::Player => &[],
        CommandName::BuildCloud => &[CLOUD],
        _ => &[ISOLATION, CLOUD],
    };
    options.extend(program.iter().map(|(name, about)| ((*name).to_owned(), *about)));
    if !options.is_empty() {
        lines.push("Options:".to_owned());
        lines.extend(columns(&options));
    }
    lines.extend([String::new(), EXIT.to_owned()]);
    lines.join("\n")
}

/// The list of the commands (`aula help`): the usage line and the summary of each.
#[must_use]
pub fn command_list() -> String {
    let mut lines = vec!["aula: storyboard-first narrated aula videos.".to_owned(), String::new()];
    lines.extend(wrap(
        "Project commands read the videos that aula.json lists, in its playlists. <chapter> is the number of a chapter in the chapter list of the page: 1 is the first, 0 the title card. Messages name the lines of the chapter modules (file:line:col).",
        WIDTH,
    ));
    lines.push(String::new());
    for row in COMMANDS {
        lines.push(usage_line(row));
        lines.extend(wrap(row.summary, WIDTH - 4).iter().map(|line| format!("    {line}")));
    }
    lines.extend([
        String::new(),
        "Run `aula <command> --help` for the arguments and the options of a command.".to_owned(),
        "Run `aula --version` for the version.".to_owned(),
    ]);
    lines.extend(wrap(
        "aula keeps one process open in the background, so the next command starts faster. Run `aula daemon status` to see it, and `aula daemon stop` to end it.",
        WIDTH,
    ));
    lines.push(EXIT.to_owned());
    lines.join("\n")
}
