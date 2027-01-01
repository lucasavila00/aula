//! # What it is
//!
//! The database and the object storage of aula-cloud: a repository layer on Postgres and S3, with typed reads and writes. It
//! knows the words of aula-cloud: organization, project, draft, version, build, run, setting. Only the two servers of
//! aula-cloud can use it.
//!
//! It is one crate because the two servers read and write the same rows and the same objects. One writes a row and the other one
//! reads it, so both need one type for it. They do not call each other for data that is here.
//!
//! # What it refuses
//!
//! - **A decision that needs only plain values.** `not_publishable` looks right here, because it is about a draft, but it needs no
//!   row: `aula-cloud-rules` has it. Two decisions need rows and are here: which of its builds a commit shows, and if Retry works,
//!   which must be true in the transaction that starts the run.
//! - **A query with a form that only one page or one server needs.** That server has it.
//! - **Who can do something.** A caller asks for a right before it calls. `Actor` only says who did it.
//!
//! Its API has no data of a page, no path, no tool, no HTTP and no SQL text. It has a text for a person only when a row keeps it, for example the
//! title of a download, or when a server cannot start.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `Store`, `open_database`, `database`, `LONGEST` | The connections of an install. A server opens them at its start, waits until they are ready, and the tables are then there | The pool and the migrations of `sqlx` |
//! | `bucket`: `Bucket`, `BucketPlace`, `BucketKey`, `Object` | The objects. An object never changes, and most have the hash of their bytes as the name | `object_store` |
//! | `orgs`, `people`, `projects`, `records` | The rows with their ids: an organization, a project, a draft, its revisions, a version, and a build with one run. The columns that repeat git are a copy | The entities of an ORM |
//! | `projects::lock` | The one lock of a project. Each change that first looks at the project takes it, in the two servers | `SELECT … FOR UPDATE` |
//! | `copies` | The copies of the repository of a project on GitHub and on GitLab, with what the last push of each one did | The remotes of a git repository |
//! | `StateColumn` | The state of a run in a query that a server has itself | `sqlx::Type` |
//! | `tasks`, `runs` | The queue: ask for a build or a download, retry it, stop a run, move it to the top. A change and its activity are in one transaction | A job queue in Postgres, for example `graphile-worker` |
//! | `log` | The lines of a run: rows while it runs, one object after its end. `keep` moves them, and `read` finds them in both places | The log of a job of GitHub Actions |
//! | `stored`, `downloads`, `players` | The keys and the JSON of the other objects: a report, a site, an MP4 file, a player. The writer and the reader are two programs | |
//! | `activity`, `install_activity` | Who did what: one JSON form for each action, in a row that never changes | The audit log of GitHub |
//! | `settings` | What an install admin changes in the web app. Each server keeps the row in its memory, and reads it again each minute | |
//! | `config`, `shared_config` | What the two config files have in common: the database, the bucket, the origin, the secrets, the values that are only in the web app, and the error of a wrong value. The frontend server writes the part that the other one needs in a row | `figment` |
//! | `random`, `random_bytes`, `time_of`, `iso` | The random part of a secret or of a link id, and the one form of a time | `getrandom`, `chrono` |
//!
//! The feature `test-support` gives a test its own database and its own bucket.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Decide on plain values: a role, a publish, the first build | `aula-cloud-rules`, also the owner of the closed lists that a column has, for example the states of a run |
//! | Do a run, and find the next one | `aula-cloud-git-build`: here are only the rows |
//! | Keep the repositories. Git is the owner of the commits, the heads and the versions | `aula-cloud-git` |
//! | Copy git into the rows of the drafts and the versions, and give a link id to a project | `aula-cloud-git-build` |
//! | Check who asks, and write an issue, a comment, a member or a session | `aula-cloud-bff` |
//! | The data of a page | `aula-cloud-contract` |
//!
//! `docs/contracts/stored-data.md` says what each column and each object means.
//!
//! # Change a query or a table
//!
//! A query that gives a whole row of this crate is here. Another query of one server is in that server.
//!
//! The files in `migrations/` make the tables: `docs/adr/46-cloud-server.md`, "The migrations", says how to
//! change it. The build checks each query with the data in `.sqlx/` of its crate. After a change of a query or of the
//! tables, write the data again, with `sqlx-cli` 0.9:
//!
//! ```sh
//! docker compose up --detach --wait postgres s3
//! export DATABASE_URL=postgres://aula:the-password-of-the-tests@127.0.0.1:5432/aula-cloud-queries
//! cd crates/aula-cloud-store
//! cargo sqlx database reset -y
//! cargo sqlx prepare
//! cd ../aula-cloud-bff
//! cargo sqlx prepare
//! cd ../aula-cloud-git-build
//! cargo sqlx prepare
//! ```
//!
//! # Tests
//!
//! The tests use the Postgres and the S3 server of `compose.yaml`. Each test has a database and a bucket of its own:
//! `src/test_support.rs` makes them, also for the tests of `aula-cloud-bff` (the feature `test-support`).

use std::time::Duration;

use std::error::Error;

use sqlx::PgPool;
use url::Url;

pub mod activity;
pub mod bucket;
pub mod config;
pub mod copies;
pub mod database;
pub mod downloads;
pub mod install_activity;
mod issue_link_ids;
pub mod log;
pub mod orgs;
pub mod people;
pub mod players;
pub mod projects;
pub mod records;
pub mod runs;
mod secrets;
pub mod settings;
pub mod shared_config;
mod start;
pub mod stored;
pub mod tasks;
#[cfg(any(test, feature = "test-support"))]
pub mod test_support;
#[cfg(test)]
mod tests;
mod time;

use crate::bucket::{Bucket, BucketKey, BucketPlace};
pub use crate::secrets::{random, random_bytes};
use crate::settings::KeptSettings;
pub use crate::start::LONGEST;
use crate::start::wait;
pub use crate::time::{iso, time_of};

/// An error of the store. `aula_diagnostic::causes` gives its text with its causes.
pub type Failure = Box<dyn Error + Send + Sync>;

/// The database and the bucket of an install.
#[derive(Clone)]
pub struct Store {
    /// The database.
    pub database: PgPool,
    /// The files that never change: all that a build makes, and the files of the web app.
    pub bucket: Bucket,
    /// The settings that an install admin changes in the web app.
    pub settings: KeptSettings,
}

/// Opens the database, with its tables. It waits for it, for 5 minutes at most.
///
/// # Errors
///
/// It is wrong, or it did not open in this time.
pub async fn open_database(url: &Url, password: &str) -> Result<PgPool, Failure> {
    let what = format!("the database {url}");
    wait(&what, LONGEST, async || database::open(url, password).await).await
}

impl Store {
    /// The store of `database`, after it opens the bucket. It waits for the bucket, for the time `longest` at most.
    ///
    /// # Errors
    ///
    /// The bucket is wrong, or it did not open in this time.
    pub async fn open(
        database: PgPool,
        s3: &BucketPlace,
        key: &BucketKey,
        longest: Duration,
    ) -> Result<Self, Failure> {
        let server = s3.endpoint_url.as_str().trim_end_matches('/');
        let what = format!("the S3 bucket {} at {server}", s3.bucket_name);
        let bucket = wait(&what, longest, async || Bucket::open(s3, key).await).await?;
        issue_link_ids::write(&database, &bucket).await?;
        let settings = KeptSettings::open(&database).await?;
        Ok(Self { database, bucket, settings })
    }

    /// The token of the requests from the frontend server to the git + build server. The tables file made it.
    pub async fn s2s_token(&self) -> sqlx::Result<String> {
        sqlx::query_scalar!("SELECT token FROM s2s").fetch_one(&self.database).await
    }
}
