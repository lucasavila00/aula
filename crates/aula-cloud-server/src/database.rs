//! The database: Postgres.

use sqlx::migrate::MigrateError;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::{AssertSqlSafe, ConnectOptions as _, Connection as _, Error, PgPool};
use tokio::time::timeout;
use url::Url;

use crate::answer::Failure;

/// Opens the database `url`. A new one gets its tables. One whose tables come from another text of the file in
/// `migrations/` is refused.
pub async fn open(url: &Url, password: &str) -> Result<PgPool, Failure> {
    let options = PgConnectOptions::from_url(url)?.password(password);
    let pool = PgPoolOptions::new();
    // A pool asks again and again: the first connection gives the reason at once.
    timeout(pool.get_acquire_timeout(), make(&options))
        .await
        .map_err(|_| format!("the database {url} does not answer"))?
        .map_err(|error| format!("the database {url} cannot be opened: {error}"))?;
    let database = pool.connect_with(options).await?;
    match sqlx::migrate!().run(&database).await {
        Err(error @ MigrateError::VersionMismatch(_)) => Err(format!(
            "the database {url} is of another version of aula-cloud: write a new name of a database in the setting \
             `database` and a new name in `repositoriesFolderName`, and empty the folder `builds`. The server then \
             starts with no data, and the old data stays ({error})"
        )
        .into()),
        done => Ok(done.map(|()| database)?),
    }
}

/// Makes the database of `options` when the server of Postgres does not have it.
async fn make(options: &PgConnectOptions) -> Result<(), Error> {
    let connected = options.connect().await;
    if let Err(Error::Database(error)) = &connected
        && error.code().as_deref() == Some("3D000")
    {
        let mut postgres = options.clone().database("postgres").connect().await?;
        let name = options.get_database().unwrap_or_default().replace('"', "\"\"");
        let made = AssertSqlSafe(format!(r#"CREATE DATABASE "{name}""#));
        sqlx::raw_sql(made).execute(&mut postgres).await?;
        return postgres.close().await;
    }
    connected?.close().await
}

/// Asks `database` one question, in the time that the pool gives to a connection.
pub async fn check(database: &PgPool) -> Result<(), Failure> {
    let asked = sqlx::query!("SELECT id FROM builds LIMIT 1").fetch_optional(database);
    timeout(database.options().get_acquire_timeout(), asked).await??;
    Ok(())
}

#[cfg(test)]
pub mod tests;
