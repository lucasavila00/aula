//! # What it is
//!
//! The state of a linter whose rules are free-form text, as plain functions: a first agent gives places of a package that can
//! break a rule, and a second one checks each place, and says if it is wrong, corrected or reported. It knows the words of a review:
//! rule, package, pair, place, suspicion, outcome.
//!
//! # What it refuses
//!
//! - **Files, git, cargo and pnpm.** To read a rule or a workspace here looks right, but the crate gets texts and hashes from
//!   its caller. So its result depends only on them.
//! - **A model of AI.** It has no name of a model and no prompt: another AI can do the same work.
//! - **What a rule means.** The crate finds a quote in a text. An agent checks that the quote breaks the rule.
//!
//! # What it exports
//!
//! | Concept | Why it is here |
//! | --- | --- |
//! | `Config` and `Workspace`: the file `repolice.json` | It says which workspace members the rules look at |
//! | `Package` and `Pair` | A package is the path of a workspace member. A pair is one rule and one package, the unit of the work |
//! | `Suspicions` and `Suspicion`: the file of the first agent for a pair | It keeps the places, and the hashes of git for the rule and the package at the check. It says if the pair needs a new check, and which places have no outcome |
//! | `Outcomes` and `Status`: the file of the second agent for a pair | It keeps how each place ended: wrong with the reason, corrected with what the code does now, or reported with the number of its issue. A place and its outcome have the same file, code and sentence of the rule |
//! | `suspect` and `ReadFile`: the check of an answer | Each quote of an answer must be in its text. So the agent has read the text. Each place must have a fact |
//! | `ANSWER`: the form of an answer | The prompt shows the same form as a refusal |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Find the workspace members and the hashes, and read and write the files | `repolice-cli` |
//! | Tell an agent how to suspect and how to review | The prompts of `repolice-cli` |
mod answer;
mod config;
mod pair;
mod text;

pub use answer::{ANSWER, suspect};
pub use config::{Config, Workspace};
pub use pair::{Outcomes, Package, Pair, Status, Suspicion, Suspicions};
pub use text::ReadFile;
