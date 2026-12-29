//! The store of aula-cloud: the tables, the rows and the queries that the two servers of aula-cloud need, and the S3
//! bucket.
//!
//! It is a separate crate because the two servers do not depend on each other: they share these rows and objects. A
//! query that only one of the two uses is in the code of that one, which can make a row of this
//! crate with the macros `builds`, `drafts` and `versions`.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `settings` | What the settings files of the two servers have in common |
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
//! `tests/support/mod.rs` makes them, also for the tests of the servers.

// The macros of `records` name the types of this crate by its name: sqlx takes no `$crate` in a query.
extern crate self as aula_cloud_store;

use std::error::Error;

use sqlx::PgPool;
use tokio::time::Instant;
use url::Url;

pub mod activity;
pub mod bucket;
pub mod database;
pub mod downloads;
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
mod start;
pub mod stored;
pub mod tasks;
mod time;

use crate::bucket::{Bucket, Place};
pub use crate::secrets::{random, random_bytes};
use crate::settings::Secrets;
pub use crate::start::Refused;
use crate::start::{LONGEST, wait};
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
}

impl Store {
    /// Opens the database, with its tables, and the bucket. It waits for the two, for 5 minutes at most.
    ///
    /// # Errors
    ///
    /// One of the two is wrong, or it did not open in this time.
    pub async fn open(database_url: &Url, s3: &Place, secrets: &Secrets) -> Result<Self, Failure> {
        let end = Instant::now() + LONGEST;
        let what = format!("the database {database_url}");
        let database =
            wait(&what, end, async || database::open(database_url, &secrets.password).await)
                .await?;
        let server = s3.endpoint_url.as_str().trim_end_matches('/');
        let what = format!("the S3 bucket {} at {server}", s3.bucket_name);
        let bucket = wait(&what, end, async || Bucket::open(s3, &secrets.key).await).await?;
        issue_link_ids::write(&database, &bucket).await?;
        Ok(Self { database, bucket })
    }

    /// The token of the requests from the frontend server to the git + build server. The tables file made it.
    pub async fn s2s_token(&self) -> sqlx::Result<String> {
        sqlx::query_scalar!("SELECT token FROM s2s").fetch_one(&self.database).await
    }
}
