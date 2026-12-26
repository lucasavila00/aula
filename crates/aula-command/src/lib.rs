//! The command line of aula: the table of the commands and their options, the help, and the parser.
//!
//! `read` makes a `Line` from the arguments after `aula`: a text to print, the version, or a `Command` to run. It does
//! no I/O. The `aula` program reads its command line one time, before it starts a command. The code of the command gets the
//! `Command` as data, also in TypeScript (`aula-engine/command`).
//!
//! The parser, the list of the commands and the help of each command come from one table (`src/table.rs`). So each
//! argument error has one form and one hint: ``run `aula <command> --help` ``. The program takes `--isolation` and
//! `--cloud` out of the arguments before `read` gets them: only the help has them.

mod help;
mod read;
mod table;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub use help::{command_help, command_list};
pub use read::{Line, read};

/// The name of a command.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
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
    /// `aula draw`.
    Draw,
    /// `aula export`.
    Export,
    /// `aula narrate`.
    Narrate,
    /// `aula mix`.
    Mix,
    /// `aula build`.
    Build,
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
            Self::Draw => "draw",
            Self::Export => "export",
            Self::Narrate => "narrate",
            Self::Mix => "mix",
            Self::Build => "build",
        }
    }

    /// Whether the command narrates a repository, or times its narration.
    const fn narrates(self) -> bool {
        matches!(self, Self::Check | Self::Timeline | Self::Preview | Self::Export | Self::Build)
    }
}

/// The captions of `aula export`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum Captions {
    /// In the picture.
    Picture,
    /// A subtitle track in the MP4.
    Track,
    /// An SRT file next to the MP4.
    Srt,
    /// None.
    Off,
}

/// A command with its arguments. An option that is not on the command line is null or false. The table has what each one
/// means.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Command {
    /// Which command it is.
    pub name: CommandName,
    /// Whether it narrates the repository, or times its narration: it starts the voice before it loads the videos.
    pub narrates: bool,
    /// The arguments that are not options, in their order. Their number is right for the command.
    pub positional: Vec<String>,
    /// `--repository <folder>`.
    pub repository: Option<String>,
    /// `--video <id>`.
    pub video: Option<String>,
    /// `--json`.
    pub json: bool,
    /// `--for-server <file>`.
    pub for_server: Option<String>,
    /// `--narrator-url <url>`.
    pub narrator_url: Option<String>,
    /// `--thumbnails <folder>`.
    pub thumbnails: Option<String>,
    /// `--dry-run`.
    pub dry_run: bool,
    /// `--no-guides`.
    pub no_guides: bool,
    /// `--captions <…>`.
    pub captions: Option<Captions>,
    /// `--resolution <…>`.
    pub resolution: Option<u32>,
    /// `--fps <30|60>`.
    pub fps: Option<u32>,
    /// `--base <path>`.
    pub base: Option<String>,
    /// `--copy-cdn`.
    pub copy_cdn: bool,
    /// `--prebuilt`.
    pub prebuilt: bool,
}

impl Command {
    /// The command `name` with no arguments.
    #[must_use]
    pub const fn new(name: CommandName) -> Self {
        Self {
            name,
            narrates: name.narrates(),
            positional: Vec::new(),
            repository: None,
            video: None,
            json: false,
            for_server: None,
            narrator_url: None,
            thumbnails: None,
            dry_run: false,
            no_guides: false,
            captions: None,
            resolution: None,
            fps: None,
            base: None,
            copy_cdn: false,
            prebuilt: false,
        }
    }
}
