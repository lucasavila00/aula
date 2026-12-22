//! The database: one SQLite file of the volume `data`.

use std::path::Path;

use sqlx::SqlitePool;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqliteSynchronous};

use crate::answer::Failure;

/// Opens the database in the folder `data`, and applies each migration that it does not have.
pub async fn open(data: &Path) -> Result<SqlitePool, Failure> {
    let options = SqliteConnectOptions::new()
        .filename(data.join("aula-cloud.sqlite"))
        .create_if_missing(true)
        // A read does not wait for a write.
        .journal_mode(SqliteJournalMode::Wal)
        // An answered write is on the disk.
        .synchronous(SqliteSynchronous::Full);
    let database = SqlitePool::connect_with(options).await?;
    sqlx::migrate!().run(&database).await?;
    Ok(database)
}
