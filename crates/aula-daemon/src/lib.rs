//! The aula daemon: one process that stays open in the background and runs the commands of the `aula` program. So a
//! command does not start V8, the engine and the voice models again.
//!
//! [`aula-daemon-contract`](../aula-daemon-contract) has the messages between the `aula` command and the daemon.
//! [`aula-runtime`](../aula-runtime) runs the JavaScript of a command. This crate is between the two: it accepts the
//! connections, and gives each command its environment, its output and its end.
//!
//! | Case | What the daemon does |
//! | --- | --- |
//! | A client sends a command | It runs the command on a thread of its own. The commands share one `Kept` of the runtime. |
//! | The connection of a command closes | It stops the command. |
//! | The code of a command throws, or a thread of it panics | That command ends with the error. The others go on. |
//! | A client asks for the stop | It stops all the commands, and ends. |
//! | No command ran for some time (`Daemon::idle`) | It ends. |
//!
//! The code of a command runs in new isolates. Nothing that it made is there for the next command.

pub mod machine;
mod remote;
mod serve;

pub use serve::Daemon;
