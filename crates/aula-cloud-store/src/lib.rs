//! The store of aula-cloud: the tables, the rows and the queries that the two servers of aula-cloud need, and the S3
//! bucket.
//!
//! It is a separate crate because the two servers do not depend on each other: they share these rows and objects. A
//! query that only one of the two uses is in the code of that one, which can make a row of this
//! crate with the macros `builds`, `drafts` and `versions`.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `config` | What the reads of the config files of the two servers have in common |
//! | `shared_config` | The config of the frontend server that the git + build server needs too |
//! | `settings` | The settings that an install admin changes in the web app |
//! | `start` | Waits for Postgres and the bucket at the start of a server |
//! | `database` | Opens Postgres, and makes the tables |
//! | `bucket` | The files that never change: all that a build makes, and the files of the web app |
//! | `orgs` | The ids and the addresses of the organizations |
//! | `projects`, `people`, `records` | The rows of the projects, the builds, the drafts and the versions |
//! | `tasks` | The builds and the downloads: ask and retry |
//! | `runs` | The runs: start, stop and move to top |
//! | `log`, `stored` | The log of a run, its report, and the other files of a build in the bucket |
//! | `downloads` | The options of an MP4 file of a video, and its place in the bucket |
//! | `activity` | The row of an action of a person or an agent |
//! | `players` | The keys of the player of each aula version |
//!
//! `docs/contracts/stored-data.md` says what each column and each object means.
//!
//! # Change a query or a table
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

// The macros of `records` name the types of this crate by its name: sqlx takes no `$crate` in a query.
extern crate self as aula_cloud_store;

use std::time::Duration;

use std::error::Error;

use sqlx::PgPool;
use url::Url;

pub mod activity;
pub mod bucket;
pub mod config;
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

use crate::bucket::{Bucket, Key, Place};
pub use crate::secrets::{random, random_bytes};
use crate::settings::Kept;
pub use crate::start::LONGEST;
pub use crate::start::Refused;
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
    pub settings: Kept,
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
        s3: &Place,
        key: &Key,
        longest: Duration,
    ) -> Result<Self, Failure> {
        let server = s3.endpoint_url.as_str().trim_end_matches('/');
        let what = format!("the S3 bucket {} at {server}", s3.bucket_name);
        let bucket = wait(&what, longest, async || Bucket::open(s3, key).await).await?;
        issue_link_ids::write(&database, &bucket).await?;
        let settings = Kept::open(&database).await?;
        Ok(Self { database, bucket, settings })
    }

    /// The token of the requests from the frontend server to the git + build server. The tables file made it.
    pub async fn s2s_token(&self) -> sqlx::Result<String> {
        sqlx::query_scalar!("SELECT token FROM s2s").fetch_one(&self.database).await
    }
}
