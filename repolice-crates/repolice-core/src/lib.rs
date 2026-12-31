//! # What it is
//!
//! The decisions of a code review by two agents, as plain functions: the first agent accuses a package, the second one
//! defends it. It knows the words of a review: rule, package, pair, place, answer, state.
//!
//! # What it refuses
//!
//! - **Files, git, cargo and pnpm.** To read a rule or a workspace here looks right, but the crate gets texts and hashes from
//!   its caller. So its result depends only on them.
//! - **A model of AI.** It has no name of a model and no prompt: another AI can do the same work.
//! - **What a rule means.** The crate finds a quote in a text. An agent decides if the quote breaks the rule.
//!
//! # What it exports
//!
//! | Concept | Why it is here |
//! | --- | --- |
//! | `Config` and `Workspace`: the file `repolice.json` | It says which workspace members the rules look at |
//! | `Package` and `Pair` | A package is the path of a workspace member. A pair is one rule and one package, the unit of the work |
//! | `Record`, `Place` and `State`: the file of a pair | It keeps the last answer, and the hashes of git for the rule and the package |
//! | `next` and `Next`: what comes next for a pair | One function decides it, for the list of the work and before each answer |
//! | `accuse`, `defend` and `ReadFile`: the check of an answer | Each quote of an answer must be in its text. So the agent has read the text. `accuse` also keeps the places of the last check that are still there, except those that a defender called false |
//! | `ACCUSATION` and `DEFENSE`: the form of each answer | A prompt shows the same form as a refusal |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Find the workspace members and the hashes, and read and write the files | `repolice-cli` |
//! | Tell an agent how to accuse and how to defend | The prompts of `repolice-cli` |
mod answer;
mod config;
mod pair;

pub use answer::{ACCUSATION, DEFENSE, ReadFile, accuse, defend};
pub use config::{Config, Workspace};
pub use pair::{Next, Package, Pair, Place, Record, State, next};
