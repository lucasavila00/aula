//! A run that reaches no file and finds no project: the code of the module of its program runs before that.

use aula_command::{Command, CommandName};
use aula_runtime::Folders;

/// `aula draw a.png`: the command of the tests. Its host has some code on stdin.
pub fn command() -> Command {
    Command { positional: vec!["a.png".to_owned()], ..Command::new(CommandName::Draw) }
}

/// The files of a run that reaches none.
pub fn no_files() -> Folders {
    Folders::open::<&str>([]).expect("no folder opens")
}
