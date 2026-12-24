//! The database: one SQLite file of the folder `data`.

use std::path::Path;

use sqlx::migrate::MigrateError;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqliteSynchronous};
use sqlx::{ConnectOptions as _, Connection as _, SqlitePool};
use tokio::time::timeout;

use crate::answer::Failure;

/// Opens the database in the folder `data`. A new one gets its tables. One whose tables come from another
/// text of the file in `migrations/` is refused.
pub async fn open(data: &Path) -> Result<SqlitePool, Failure> {
    let options = SqliteConnectOptions::new()
        .filename(data.join("aula-cloud.sqlite"))
        .create_if_missing(true)
        // A read does not wait for a write.
        .journal_mode(SqliteJournalMode::Wal)
        // An answered write is on the disk.
        .synchronous(SqliteSynchronous::Full);
    let database = SqlitePool::connect_with(options).await?;
    match sqlx::migrate!().run(&database).await {
        Err(error @ (MigrateError::VersionMismatch(_) | MigrateError::VersionMissing(_))) => {
            Err(format!(
                "the database in {} is of another version of aula-cloud: write a new folder in the setting \
                 `data`, for example \"/data/053\". The server then starts with no data, and the old data \
                 stays in its folder ({error})",
                data.display()
            )
            .into())
        }
        done => Ok(done.map(|()| database)?),
    }
}

/// Reads the file of `database`, in the time that the pool gives to a connection. It opens the file
/// again: a connection of the pool can answer from its memory when the file is gone.
pub async fn check(database: &SqlitePool) -> Result<(), Failure> {
    let options = database.connect_options().as_ref().clone().create_if_missing(false);
    timeout(database.options().get_acquire_timeout(), async {
        let mut connection = options.connect().await?;
        sqlx::query!("SELECT id FROM builds LIMIT 1").fetch_optional(&mut connection).await?;
        connection.close().await
    })
    .await??;
    Ok(())
}

#[cfg(test)]
mod tests;
