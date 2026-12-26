//! The messages between the `aula` command and the aula daemon.
//!
//! The daemon is one aula process that stays open in the background. The `aula` command is its client: it sends its
//! arguments, writes the output that comes back, and ends with the exit code of the answer. The two are the same program
//! file, so a message has no version.
//!
//! One connection is one request. A message is JSON after its length: 4 bytes, little endian ([`write`] and [`read`]).
//!
//! | The client sends | The daemon answers |
//! | --- | --- |
//! | [`Request::Run`] | [`Answer::Output`] for each text of the command, then [`Answer::End`] |
//! | [`Request::Status`] | [`Answer::Status`] |
//! | [`Request::Stop`] | [`Answer::Stopped`], when no command runs |
//!
//! No message stops one command. When the connection of a command closes, the daemon stops the command. So Ctrl+C, a kill
//! and a closed terminal are one case. When the daemon ends, its connections close with no `End`.

mod frame;

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

pub use frame::{read, write};

/// The first and only message of a client on a connection.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Request {
    /// Run a command.
    Run(Run),
    /// Say what the daemon does: `aula daemon status`.
    Status,
    /// Stop the commands and end the daemon: `aula daemon stop`.
    Stop,
}

/// A command, with all that a process of its own would have.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Run {
    /// The arguments after `aula`.
    pub args: Vec<String>,
    /// The current folder, an absolute path.
    pub cwd: String,
    /// The home folder.
    pub home: String,
    /// The folder of the temporary files.
    pub temp: String,
    /// Whether the stderr of the client is a terminal.
    pub terminal: bool,
    /// The environment variables of the client.
    pub variables: BTreeMap<String, String>,
    /// The text on the stdin of the client. `None`: the command reads no stdin.
    pub stdin: Option<String>,
}

/// A message of the daemon.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Answer {
    /// A text that the command wrote. The client writes it at once.
    Output {
        /// Where the command wrote it.
        to: Output,
        /// The text, with no added newline.
        text: String,
    },
    /// The command ended. It is the last message.
    End {
        /// The exit code of the client.
        code: i32,
    },
    /// What the daemon does.
    Status(Status),
    /// No command runs, and the daemon ends now.
    Stopped,
}

/// An output of a command.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Output {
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
    /// The commands that run, in the order of their start.
    pub running: Vec<Running>,
}

/// A command that runs.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Running {
    /// Its arguments after `aula`.
    pub args: Vec<String>,
    /// Its current folder.
    pub cwd: String,
}
