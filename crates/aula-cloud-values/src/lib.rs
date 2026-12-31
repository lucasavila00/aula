//! The values of aula-cloud: the closed lists of its rows, such as the state of a run or the role of a person, and the values
//! of git. It also has the calls between its two servers, and the sentences that both servers say.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `projects` | Who can watch a project, and the state of a draft |
//! | `runs` | The state of a run, the captions of an MP4 file, and how a sentence got its sound |
//! | `actions` | Who did something, and if it was on a page or through an agent |
//! | `roles` | The roles, the rights, and the one table of which role has which right |
//! | `settings` | The name of each setting of the install, and the ways to connect an agent |
//! | `git` | What a repository has: a commit, a published version, a changed file |
//! | `pushes` | What the agent of a person reads after a push |
//! | `s2s` | The calls of the frontend server to the git + build server |
//!
//! It is a separate crate because the store writes these values in its rows, the two servers decide with them, the git
//! server reads the commits, and the web pages show all of them. The database must not depend on the pages, and the pages
//! must not depend on the database. So each value has one type here, and both sides use it.
//!
//! It has no table, no page and no path, and it runs no git: `aula-git-server` does.
//!
//! `aula-cloud-contract` writes the types of this crate that a page uses as TypeScript, with its own types.

#![expect(missing_docs, reason = "the comment of a type says what its fields are")]

mod actions;
pub mod git;
mod projects;
pub mod pushes;
mod roles;
mod runs;
pub mod s2s;
mod settings;

pub use actions::{DoneBy, Platform};
pub use projects::{DraftState, Visibility};
pub use roles::{Right, Role};
pub use runs::{Captions, RunState, SpeechResult};
pub use settings::{AgentSetup, InstallSetting};
