//! The aula daemon: one process that stays open in the background and runs the commands of the `aula` program. So a
//! command does not start V8, the engine and the voice models again.
//!
//! `contract` has the messages between the `aula` command and the daemon, and the place of the socket.
//! The other modules of this crate run a command. This one accepts the
//! connections, and gives each command its environment, its output and its end.
//!
//! | Case | What the daemon does |
//! | --- | --- |
//! | A client sends a command | It runs the command on a thread of its own. The commands share one `Kept` of the runtime. |
//! | The connection of a command closes | It stops the command. |
//! | The code of a command throws, or a thread of it panics | That command ends with the error. The others go on. |
//! | A client does not see the files that the daemon sees | It runs nothing, and says so. |
//! | A client asks for the stop | It stops all the commands, and ends. |
//! | Its program file was replaced | It starts no new command, and ends after those that run. |
//! | A command uses an asset cache that no command before it used | It cleans the results in it (`cached-dag`), now and then every 10 minutes, on a thread of its own. |
//! | No command ran for some time (`Daemon::idle`) | It ends. |
//!
//! The code of a command runs in new isolates. Nothing that it made is there for the next command.
//!
//! ## A daemon for one command
//!
//! `Commands::once` runs one command for one client, on any two streams. It has no socket, no log and no idle time. The
//! code that runs the command, and the host that the command gets (`src/daemon/remote.rs`), are the same.
//!
//! ## Code that a person does not trust
//!
//! | Part | What it does |
//! | --- | --- |
//! | `CommandRun::in_sandbox` | It takes from a command all that the code must not have of the person. The client calls it. |
//! | `Permissions` | The files and the addresses that the host gives a command with `CommandRun::sandbox` |
//! | `watch` | It ends the process of a command that goes over its memory or its time. The process that started it calls it. |
//!
//! Only a daemon for one command takes `CommandRun::sandbox`: its memory is the memory of that command.
//!
//! `CommandRun::max_memory` is the setting `limits.maxMemoryGigabytes`, or its default. The daemon shares it between the work of all its
//! commands. When the computer or its container has less memory, that number counts. It gets the number at its start and keeps it: a command with another number ends this daemon and starts a new
//! one. Only `watch` ends a process that goes over the number.
//!
//! ## The end
//!
//! A daemon that ends removes its socket before a client can see that it ends. So a client that connects again finds no
//! daemon, or a newer one. A daemon never removes the socket of a newer one: it looks at the file under the lock of
//! `DaemonPlace::lock`.
//!
//! ## What a command gets
//!
//! | From its client | From the daemon |
//! | --- | --- |
//! | The arguments, the current folder, the temporary folder, the asset cache, the file with the settings, the certificates, the environment variables, the text on stdin, the umask | The cores and the memory of the computer, `tsc`, the time zone and the language |
//!
//! `ffmpeg` is the one on the `PATH` of the client.
//!
//! ## The settings of the computer
//!
//! `ComputerSettings` (`src/daemon/config.rs`) reads `~/.config/aula/config.jsonc`, and no other code does: a new setting of the computer goes
//! there. The `aula` command reads the file at its start, and stops when it is wrong. The daemon reads it before each cleaning, so
//! a change needs no restart.
//!
//! ## The log
//!
//! Each line has the time in UTC. The reason of an end is there before a client can see that the daemon ends. The log is also the stderr of the process, so it has what V8 and a panic write.

mod commands;
mod config;
pub mod contract;
mod log;
mod permissions;
mod remote;
mod serve;
mod system;
mod watch;

pub use commands::Commands;
pub use config::ComputerSettings;
pub use serve::Daemon;
pub use watch::{ProcessLimits, until_over, watch};
