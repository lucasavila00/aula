//! What the `aula` command and the aula daemon must know of each other: their messages, the place of the socket, and the
//! build id of a program.
//!
//! The daemon is one aula process that stays open in the background. The `aula` command is its client: it sends its
//! arguments, writes the output that comes back, and ends with the exit code of the answer.
//!
//! ## The messages
//!
//! One connection is one request. A message is JSON after its length: 4 bytes, little endian (`write` and `read`).
//!
//! | The client sends | The daemon answers |
//! | --- | --- |
//! | `DaemonRequest::Run` | `Answer::Started`, then `Answer::Out` for each text of the command, then `Answer::End` |
//! | `DaemonRequest::Run`, after the program file of the daemon was replaced, or with another `CommandRun::max_memory` than that of the daemon | `Answer::OtherDaemon`: the client connects again, and gets a new daemon |
//! | `DaemonRequest::Run`, when the client does not see the files of the daemon | `Answer::OtherSystem` |
//! | `DaemonRequest::Status` | `Answer::Status` |
//! | `DaemonRequest::Stop` | `Answer::Stopping`. The connection closes when the daemon ends. |
//!
//! No message stops one command. When the connection of a command closes, the daemon stops the command. So Ctrl+C, a kill
//! and a closed terminal are one case. When the daemon ends, its connections close with no `End`. With no `Started` before,
//! the daemon ran nothing, and the client connects again.
//!
//! ## The place
//!
//! Each user has one folder for the sockets (`DaemonPlace::make_folder`). The name of a socket has the build id of its program
//! (`build_id`, `DaemonPlace::of`). So a client and its daemon are always the same build, and a message has no version.

mod build;
mod frame;
mod place;

use std::num::NonZeroU32;

use crate::Env;
use crate::command::Command;
use serde::{Deserialize, Serialize};

pub use build::build_id;
pub use frame::{read, write};
pub use place::DaemonPlace;

/// The first and only message of a client on a connection.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum DaemonRequest {
    /// Run a command.
    Run(Box<CommandRun>),
    /// Say what the daemon does: `aula daemon status`.
    Status,
    /// Stop the commands and end the daemon: `aula daemon stop`.
    Stop,
}

/// A command, with all that a process of its own would have.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommandRun {
    /// What it runs.
    pub command: Command,
    /// The arguments as the person wrote them, for the status and the log of the daemon. `<url>` is in the place of the URL
    /// of `--speech-server`.
    pub args: Vec<String>,
    /// The environment of the client.
    pub env: Env,
    /// The umask of the client: the rights that a new file does not get.
    pub umask: u32,
    /// The text on the stdin of the client. `None`: the command reads no stdin.
    pub stdin: Option<String>,
    /// Whether the command gets only the files and the addresses of `--isolation sandbox`. Only a daemon for one command takes it.
    pub sandbox: bool,
    /// The most memory that the process can use, in bytes.
    pub max_memory: u64,
    /// The sentences that the command asks of the speech server at the same time.
    pub speech_requests_at_once: NonZeroU32,
}

/// A message of the daemon.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Answer {
    /// The daemon runs the command from now on.
    Started,
    /// A text that the command wrote. The client writes it at once.
    Out {
        /// Where the command wrote it.
        to: Stream,
        /// The text, with no added newline.
        text: String,
    },
    /// The command ended. It is the last message.
    End {
        /// The exit code of the client.
        code: i32,
    },
    /// The command needs another daemon: the program file was replaced, or the daemon has another limit of memory. This
    /// one ran nothing, and it ends when its commands end.
    OtherDaemon,
    /// The client does not see the files that the daemon sees: it is in a sandbox or in a container. The daemon ran
    /// nothing.
    OtherSystem,
    /// What the daemon does.
    Status(Status),
    /// The daemon stops its commands and ends.
    Stopping,
}

/// An output of a command.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Stream {
    /// The result.
    Stdout,
    /// The messages.
    Stderr,
}

/// What the daemon does.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Status {
    /// The process id of the daemon.
    pub pid: u32,
    /// The build id of its program.
    pub build_id: String,
    /// The version of TypeScript of its program.
    pub(crate) typescript: String,
    /// The path of its log.
    pub log: String,
    /// The commands that run, in the order of their start.
    pub running: Vec<Running>,
}

/// A command that runs.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Running {
    /// Its current folder.
    pub cwd: String,
    /// Its arguments after `aula`.
    pub args: Vec<String>,
}
