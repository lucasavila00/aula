//! The database: Postgres.

use std::time::Duration;

use sqlx::migrate::MigrateError;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::{AssertSqlSafe, ConnectOptions as _, Connection as _, Error, PgPool};
use tokio::time::timeout;
use url::Url;

use crate::Failure;
use crate::start::{ONE_TRY, Refused};

/// The code of Postgres for a database that is not there.
const NO_DATABASE: &str = "3D000";
/// Postgres starts, or it has too many connections.
const LATER: [&str; 2] = ["57P03", "53300"];
/// The user has no right to do it.
const NO_RIGHT: &str = "42501";
/// The database is there: another server made it before, or at the same moment.
const MADE: [&str; 2] = ["42P04", "23505"];

/// Tries one time to open the database `url`. A new one gets its tables. One whose tables come from another text of the
/// file in `migrations/` is refused.
pub async fn open(url: &Url, password: &str) -> Result<PgPool, Refused> {
    let options = PgConnectOptions::from_url(url).map_err(|error| Refused::Wrong(error.into()))?;
    let options = options.password(password);
    // A pool asks again and again: the first connection gives the reason at once.
    let connected = timeout(ONE_TRY, async {
        make(url, &options).await?;
        let connected = PgPoolOptions::new().connect_with(options).await;
        connected.map_err(|error| refused(url, &error))
    });
    let database = connected.await.map_err(|_| Refused::no_answer())??;
    match sqlx::migrate!().run(&database).await {
        Ok(()) => Ok(database),
        Err(error @ MigrateError::VersionMismatch(_)) => Err(Refused::Wrong(
            format!(
                "the database {url} is of another version of aula-cloud: write a new name of a database in the setting \
                 `databaseUrl`, and a new name in `repositoriesFolderName`. The servers then \
                 start with no data, and the old data stays ({error})"
            )
            .into(),
        )),
        Err(error) => Err(Refused::Wrong(error.into())),
    }
}

/// Makes the database of `options`, which is at `url`, when the server of Postgres does not have it.
async fn make(url: &Url, options: &PgConnectOptions) -> Result<(), Refused> {
    let refused = |error: Error| refused(url, &error);
    match options.connect().await {
        Err(error) if code(&error).as_deref() == Some(NO_DATABASE) => {}
        connected => return connected.map_err(refused)?.close().await.map_err(refused),
    }
    let mut postgres = match options.clone().database("postgres").connect().await {
        Err(Error::Database(error)) if !is_one_of(error.code().as_deref(), &LATER) => {
            return Err(cannot_make(options, error.message()));
        }
        connected => connected.map_err(refused)?,
    };
    let name = quoted(options.get_database().unwrap_or_default());
    let made = sqlx::raw_sql(AssertSqlSafe(format!("CREATE DATABASE {name}")));
    match made.execute(&mut postgres).await {
        Err(Error::Database(error)) if is_one_of(error.code().as_deref(), &MADE) => {}
        Err(Error::Database(error)) if error.code().as_deref() == Some(NO_RIGHT) => {
            return Err(cannot_make(options, error.message()));
        }
        done => {
            done.map_err(refused)?;
        }
    }
    postgres.close().await.map_err(refused)
}

fn code(error: &Error) -> Option<String> {
    Some(error.as_database_error()?.code()?.into_owned())
}

fn is_one_of(code: Option<&str>, codes: &[&str]) -> bool {
    code.is_some_and(|code| codes.contains(&code))
}

/// `name` in SQL.
fn quoted(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// Why the database `url` did not open.
fn refused(url: &Url, error: &Error) -> Refused {
    match error {
        // No answer, or no safe connection: the network, the name or the certificate can come later.
        Error::Io(_) => Refused::NotYet(error.to_string()),
        Error::Database(answer) if is_one_of(answer.code().as_deref(), &LATER) => {
            Refused::NotYet(answer.message().to_owned())
        }
        _ => Refused::Wrong(format!("the database {url} cannot be opened: {error}").into()),
    }
}

/// The database is not there, and Postgres said `why` its user cannot make it. A person can make it later.
fn cannot_make(options: &PgConnectOptions, why: &str) -> Refused {
    let database = quoted(options.get_database().unwrap_or_default());
    let user = quoted(options.get_username());
    Refused::NotYet(format!(
        "the database {database} does not exist, and the user {user} cannot make it ({why}). Make the database \
         {database} with the owner {user}, or give the user the right to make it: ALTER ROLE {user} CREATEDB"
    ))
}

/// Asks `database` one question. A probe of Kubernetes does not wait long for the answer.
pub async fn check(database: &PgPool) -> Result<(), Failure> {
    let asked = sqlx::query!("SELECT id FROM runs LIMIT 1").fetch_optional(database);
    timeout(Duration::from_secs(2), asked).await??;
    Ok(())
}
