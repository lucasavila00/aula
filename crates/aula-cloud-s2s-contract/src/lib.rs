//! The s2s contract of aula-cloud: the calls of the frontend server (`aula-cloud-bff`) to the git + build server
//! (`aula-cloud-git-build`). `docs/adr/46-cloud-server.md` says what each of the two servers has.
//!
//! It is a separate crate because the two programs do not depend on each other: they share the types of the calls, and
//! the plain values of git that the pages show.
//!
//! | Call | What it is |
//! | --- | --- |
//! | A type with `Call` | A `POST` to its path, with its JSON. The answer is the JSON of `Call::Answer`. |
//! | `ReadFile` | A `POST` with JSON. The answer is the bytes of the file, or 404. |
//! | `AskSpeech` | A `POST` with JSON. The answer is the bytes of the speech server, with the header `Speech-Cost-Dollars` for a sentence, or 422 and the JSON of a `SpeechRefusal`. |
//! | `/git/<repository>.git/…` | A clone, a fetch or a push of git, as a stream. `PERSON` and `EMAIL` say who does it. |
//!
//! Each request has `Authorization: Bearer <token>`, with the token of the table `s2s` of Postgres, and `contract()`
//! in `CONTRACT`: a hash of the calls and of their types. The git + build server answers another token with 401, and
//! another contract with 409 and its own one. `SETTINGS` has the values of the settings that are in the files of the two
//! servers: the git + build server writes in its log which ones are different, and refuses nothing. It answers an error of its own with 500, and its log has the error.

mod calls;
mod contract;
mod exchange;
mod git;
mod ids;
mod speech;

use std::fmt;

pub use aula_cloud_contract::CommitId;
pub use calls::{
    BaseOf, BranchOf, Call, ChangesOf, CloseDraft, Log, MakeRepository, OneCommit, Paths, Publish,
    READ_FILE, ReadFile, SquashedBy, Tree, VersionCommits,
};
pub use contract::contract;
pub use exchange::{Exchange, Service, Step};
pub use git::{Commit, Entry, Signature, Version, not_in_draft, text_of};
pub use ids::{RepositoryId, is_name};
pub use speech::{ASK_SPEECH, AskSpeech, SpeechAnswer, SpeechRefusal, answered};

/// The header with the `contract()` of the server that asks.
pub const CONTRACT: &str = "aula-s2s-contract";
/// The header with the settings that are in the files of the two servers, with their values in the frontend server: a JSON
/// object of strings, for example `{"appUrl":"https://videos.example.com"}`.
pub const SETTINGS: &str = "aula-settings";
/// The header with the id of the person who clones or pushes.
pub const PERSON: &str = "aula-person";
/// The header with the email of the person who clones or pushes, in UTF-8.
pub const EMAIL: &str = "aula-email";

/// The error in the log of each of the two servers when they have two contracts.
pub struct AnotherContract<'a> {
    /// The contract of the frontend server.
    pub bff: &'a str,
    /// The contract of the git + build server.
    pub git_build: &'a str,
}

impl fmt::Display for AnotherContract<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "aula-cloud-bff has the s2s contract {} and aula-cloud-git-build has the s2s contract {}: their releases have \
             different calls. Deploy the same release to the two servers. Until then, nothing that needs git works",
            self.bff, self.git_build
        )
    }
}
