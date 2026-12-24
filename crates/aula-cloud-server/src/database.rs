//! The database: one SQLite file of the volume `data`.

use std::path::Path;

use sqlx::migrate::MigrateError;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqliteSynchronous};
use sqlx::{ConnectOptions as _, Connection as _, SqlitePool};
use tokio::time::timeout;

use crate::answer::Failure;

/// Opens the database `file`. A new one gets its tables. One whose tables come from another
/// text of the file in `migrations/` is refused.
pub async fn open(file: &Path) -> Result<SqlitePool, Failure> {
    let options = SqliteConnectOptions::new()
        .filename(file)
        .create_if_missing(true)
        // A read does not wait for a write.
        .journal_mode(SqliteJournalMode::Wal)
        // An answered write is on the disk.
        .synchronous(SqliteSynchronous::Full);
    let database = SqlitePool::connect_with(options).await?;
    match sqlx::migrate!().run(&database).await {
        Err(error @ (MigrateError::VersionMismatch(_) | MigrateError::VersionMissing(_))) => {
            Err(format!(
                "the database {} is of another version of aula-cloud: write new names in the settings \
                 `databaseFileName` and `repositoriesFolderName`, and empty the folder `builds`. The server then \
                 starts with no data, and the old data stays in the folder `data` ({error})",
                file.display()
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
