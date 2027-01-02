//! The command line of aula: the table of the commands and their options, the help, and the parser.
//!
//! `read` makes a `CommandLine` from the arguments after `aula`: a text to print, the version, a `Command` to run, or a form
//! that only other programs of aula use. It does no I/O. The `aula` program reads its command line one time, before it starts a command. The code of the command gets the
//! `Command` as data.
//!
//! The parser, the list of the commands and the help of each command come from one table (`src/command/table.rs`). So each
//! argument error has one form and one hint: ``run `aula <command> --help` ``, or ``run `aula --help` `` with no command. The `aula` program looks at no
//! argument before `read`. The help does not have the forms that only other programs of aula use: the README of `aula-cli`
//! has them.

mod help;
mod read;
mod table;

use serde::{Deserialize, Serialize};

pub use help::{command_help, command_list};
pub use read::{CommandLine, read};

/// The name of a command.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CommandName {
    /// `aula install`.
    Install,
    /// `aula check`.
    Check,
    /// `aula timeline`.
    Timeline,
    /// `aula preview`.
    Preview,
    /// `aula speak`.
    Speak,
    /// `aula music`.
    Music,
    /// `aula draw`.
    Draw,
    /// `aula export`.
    Export,
    /// `aula export-cloud`.
    #[serde(rename = "export-cloud")]
    ExportCloud,
    /// `aula build`.
    Build,
    /// `aula build-cloud`.
    BuildCloud,
    /// `aula player`.
    Player,
    /// `aula daemon`.
    Daemon,
}

impl CommandName {
    /// The name on the command line.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Install => "install",
            Self::Check => "check",
            Self::Timeline => "timeline",
            Self::Preview => "preview",
            Self::Speak => "speak",
            Self::Music => "music",
            Self::Draw => "draw",
            Self::Export => "export",
            Self::ExportCloud => "export-cloud",
            Self::Build => "build",
            Self::BuildCloud => "build-cloud",
            Self::Player => "player",
            Self::Daemon => "daemon",
        }
    }
}

/// The process in which a command runs the code of a video, and what the code reaches.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Isolation {
    /// The daemon that all commands share.
    None,
    /// A daemon of its own.
    Process,
    /// A daemon of its own, which gives the code only some files and addresses.
    Sandbox,
}

/// The captions of `aula export`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportCaptions {
    /// In the picture.
    Picture,
    /// A caption track in the MP4.
    Track,
    /// An SRT file next to the MP4.
    Srt,
    /// None.
    Off,
}

/// A command with its arguments. An option that is not on the command line is null or false. The table has what each one
/// means.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Command {
    /// Which command it is.
    pub name: CommandName,
    /// The arguments that are not options, in their order. Their number is right for the command.
    pub positional: Vec<String>,
    /// `--project <folder>`.
    pub project: Option<String>,
    /// `--video <id>`.
    pub video: Option<String>,
    /// `--json`.
    pub json: bool,
    /// `--words`.
    pub words: bool,
    /// `--text <phrase>`.
    pub text: Option<String>,
    /// `--narrator <voice>`. Only `aula speak` takes more than one.
    pub narrators: Vec<String>,
    /// `--speech-server <url>`.
    pub speech_server: Option<String>,
    /// `--track <id>`.
    pub track: Option<String>,
    /// Each `--seed <text>`.
    pub seeds: Vec<String>,
    /// `--dry-run`.
    pub dry_run: bool,
    /// `--no-guides`.
    pub no_guides: bool,
    /// `--captions <…>`.
    pub captions: Option<ExportCaptions>,
    /// `--resolution <…>`.
    pub resolution: Option<u32>,
    /// `--fps <30|60>`.
    pub fps: Option<u32>,
    /// `--ignore-memory`.
    pub ignore_memory: bool,
    /// `--base <path>`.
    pub base: Option<String>,
    /// `--copy-cdn`.
    pub copy_cdn: bool,
    /// `--prebuilt`.
    pub prebuilt: bool,
    /// `--isolation <…>`.
    pub isolation: Option<Isolation>,
    /// `--cloud <origin>`: the server of the hosted files.
    pub cloud: Option<String>,
}

impl Command {
    /// The command `name` with no arguments.
    #[must_use]
    pub const fn new(name: CommandName) -> Self {
        Self {
            name,
            positional: Vec::new(),
            project: None,
            video: None,
            json: false,
            words: false,
            text: None,
            narrators: Vec::new(),
            speech_server: None,
            track: None,
            seeds: Vec::new(),
            dry_run: false,
            no_guides: false,
            captions: None,
            resolution: None,
            fps: None,
            ignore_memory: false,
            base: None,
            copy_cdn: false,
            prebuilt: false,
            isolation: None,
            cloud: None,
        }
    }
}
