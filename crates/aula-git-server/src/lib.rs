//! The git server of aula-cloud: git's smart HTTP for `/git/<repository>.git`, the rules of a
//! push, Publish and Close. Its contract is `docs/contracts/git.md`.
//!
//! It is a separate crate because it is only git. It has no database, no sign-in and no builds. A request
//! names a repository and says who asks, in the headers `PERSON` and `EMAIL` of `aula-cloud-s2s-contract`: the
//! frontend server (`aula-cloud-bff`) checked the token and the address before. The server that uses this crate
//! lets in only the requests of the frontend server, and says what to do after a push (`Host`).
//!
//! It runs the program `/usr/bin/git`, with a clean environment and no configuration of the machine
//! or the user. It never searches `PATH`. A repository is one bare repository in the folder of
//! `Repositories`. `Repositories::command` gives this git to the build, which writes the files of a
//! commit with it.
//!
//! The pages read a repository with `Repositories::read`. It uses the library `gix`, not the program
//! git: one page reads the commits of many repositories.
//!
//! # What the server that uses it does
//!
//! 1. Its `main` calls `pre_receive` first. Git starts the same program again as the `pre-receive`
//!    hook of a push, and this call is then the whole program.
//! 2. It merges `router` in its own router.
//! 3. It calls `Repositories::publish` and `Repositories::close` where a thread can block
//!    (`tokio::task::spawn_blocking`). One process serves the folder: a lock in the process gives
//!    each publish its turn. `Repositories::read` and the functions of a `Repository` also block.
//!
//! ```no_run
//! use std::process::ExitCode;
//!
//! fn main() -> ExitCode {
//!     if let Some(code) = aula_git_server::pre_receive() {
//!         return code;
//!     }
//!     // Start the server.
//!     ExitCode::SUCCESS
//! }
//! ```
//!
//! # How a push is refused
//!
//! The hook checks the push while git keeps its new objects apart, so a push that it refuses leaves
//! nothing.
//!
//! The pushes of one repository run one at a time, from the hook to the end of `Host::pushed`. So the
//! hook sees each push before it, and a commit is the head of one draft only. The server reads the
//! whole request before the turn of the push: a slow client does not stop the others.
//!
//! A person can publish a draft after the hook accepts a push to it and before git moves the ref. The
//! draft then has the commits of that push, and the version does not. The draft stays published, and
//! the refusal of the next push gives the commands that put these commits too in a new draft.
//!
//! Git's own answer to a refusal is only `pre-receive hook declined`. The hook writes the reason in a
//! file of the request, and the server puts it in the answer, next to the name of the ref.

mod changes;
mod git;
mod hook;
mod http;
mod pkt;
mod publish;
mod read;
mod repositories;

pub use hook::{Head, pre_receive};
pub use http::{FileLimit, Host, Push, router};
pub use publish::{Merged, MergedSide, Publish, Published};
pub use read::{Refs, Repository};
pub use repositories::{Error, Repositories};
