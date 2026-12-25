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
//! | `/git/<repository>.git/…` | A clone, a fetch or a push of git, as a stream. `PERSON` and `EMAIL` say who does it. |
//!
//! Each request has `Authorization: Bearer <token>`, with the token of the table `s2s` of Postgres, and the version of
//! aula-cloud in `VERSION`. The git + build server answers another token with 401, and another version with 409 and its own
//! version. It answers an error of its own with 500, and its log has the error.

mod calls;
mod exchange;
mod git;
mod ids;

use std::fmt;

pub use calls::{
    Base, BranchWith, BuildHead, Call, CloseDraft, FileOf, Log, MakeRepository, NoBuild, OneCommit,
    Paths, Publish, READ_FILE, ReadFile, SquashedBy, Tree, Versions,
};
pub use exchange::{Exchange, Service, Step};
pub use git::{Commit, Entry, EntryType, Signature, Squashed, Version};
pub use ids::{CommitId, RepositoryId, is_name};

/// The header with the version of aula-cloud of the server that asks.
pub const VERSION: &str = "aula-version";
/// The header with the id of the person who clones or pushes.
pub const PERSON: &str = "aula-person";
/// The header with the email of the person who clones or pushes, in UTF-8.
pub const EMAIL: &str = "aula-email";

/// The error in the log of each of the two servers when they are of two versions.
pub struct AnotherVersion<'a> {
    /// The version of the frontend server.
    pub bff: &'a str,
    /// The version of the git + build server.
    pub git_build: &'a str,
}

impl fmt::Display for AnotherVersion<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "aula-cloud-bff has the version {} and aula-cloud-git-build has the version {}: update the server of the \
             older release. Until then, nothing that needs git works",
            self.bff, self.git_build
        )
    }
}
