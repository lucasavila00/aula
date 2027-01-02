//! The databases of the tests: each test has its own, in the Postgres of `compose.yaml`.

use std::env;
use std::hash::{DefaultHasher, Hash as _, Hasher as _};
use std::thread;

use sqlx::{AssertSqlSafe, Connection as _, PgConnection};
use tokio::runtime::Builder;
use tokio::sync::OnceCell;
use url::Url;
use uuid::Uuid;

use crate::database;

/// The variable with the URL of another Postgres, with a password. Its user can make databases.
const POSTGRES: &str = "AULA_CLOUD_TEST_POSTGRES";
/// The one of `compose.yaml`.
const COMPOSE: &str = "postgres://aula:the-password-of-the-tests@127.0.0.1:5432/postgres";

/// The URL of the Postgres of the tests, with its password.
pub(crate) fn postgres() -> Url {
    let url = env::var(POSTGRES).unwrap_or_else(|_| COMPOSE.to_owned());
    Url::parse(&url).unwrap()
}

/// The password of each database of a test.
pub fn password() -> String {
    postgres().password().unwrap().to_owned()
}

/// The code of Postgres for a database that is there already.
const MADE: &str = "42P04";

/// The databases of one test. A server makes each one when it opens it, with its tables, as the server of an install
/// does, or the test makes it with [`Databases::with_tables`]. A drop removes them, and the users whose names start as
/// theirs.
pub struct Databases(String);

impl Databases {
    /// The names of the databases. It connects one time, to see that there is a Postgres.
    pub(crate) async fn new() -> Self {
        let connected = PgConnection::connect(postgres().as_str()).await;
        let connected = connected.unwrap_or_else(|error| {
            panic!(
                "the tests need a Postgres: run `docker compose up --detach --wait postgres`, or give the URL of \
                 another one in {POSTGRES} ({error})"
            )
        });
        connected.close().await.unwrap();
        Self(format!("test-{}", Uuid::new_v4()))
    }

    /// The databases of a test that does not check how a server makes its tables. The one of the release `release` is there,
    /// with its tables: a copy takes a third of the time of the tables.
    pub async fn with_tables(release: &str) -> Self {
        static EMPTY: OnceCell<String> = OnceCell::const_new();
        let databases = Self::new().await;
        let empty = EMPTY.get_or_init(|| databases.empty()).await;
        let made = &databases.url(release).path()[1..].to_owned();
        let mut postgres = PgConnection::connect(postgres().as_str()).await.unwrap();
        let copy = AssertSqlSafe(format!(r#"CREATE DATABASE "{made}" TEMPLATE "{empty}""#));
        sqlx::raw_sql(copy).execute(&mut postgres).await.unwrap();
        postgres.close().await.unwrap();
        databases
    }

    /// The name of a database with each table and no row. It stays in Postgres for the next run: its name has the hash of the
    /// files in `migrations/`.
    async fn empty(&self) -> String {
        let mut hash = DefaultHasher::new();
        for file in sqlx::migrate!().iter() {
            file.checksum.hash(&mut hash);
        }
        let name = format!("empty-{:016x}", hash.finish());
        let mut postgres = PgConnection::connect(postgres().as_str()).await.unwrap();
        let there = "SELECT EXISTS (SELECT FROM pg_database WHERE datname = $1)";
        if sqlx::query_scalar(there).bind(&name).fetch_one(&mut postgres).await.unwrap() {
            return name;
        }
        let url = self.url("empty");
        database::open(&url, &password()).await.unwrap().close().await;
        // Another process can do the same: the first one gives the name, and a drop removes the other database.
        let rename = format!(r#"ALTER DATABASE "{}" RENAME TO "{name}""#, &url.path()[1..]);
        match sqlx::raw_sql(AssertSqlSafe(rename)).execute(&mut postgres).await {
            Err(sqlx::Error::Database(error)) if error.code().as_deref() == Some(MADE) => {}
            renamed => {
                renamed.unwrap();
            }
        }
        name
    }

    /// The URL of the database of the release `release`.
    pub fn url(&self, release: &str) -> Url {
        let mut url = postgres();
        url.set_password(None).unwrap();
        url.set_path(&format!("{}-{release}", self.0));
        url
    }
}

impl Drop for Databases {
    fn drop(&mut self) {
        let name = self.0.clone();
        let removed = thread::spawn(move || {
            let runtime = Builder::new_current_thread().enable_all().build().unwrap();
            runtime.block_on(remove(&name)).unwrap();
        });
        // A panic in a drop would hide the error of the test: the thread wrote its own.
        let _ = removed.join();
    }
}

async fn remove(name: &str) -> sqlx::Result<()> {
    let mut postgres = PgConnection::connect(postgres().as_str()).await?;
    let names = "SELECT datname::TEXT FROM pg_database WHERE starts_with(datname, $1)";
    let names: Vec<String> = sqlx::query_scalar(names).bind(name).fetch_all(&mut postgres).await?;
    for name in names {
        // `FORCE` closes the connections of the server of the test.
        let drop = AssertSqlSafe(format!(r#"DROP DATABASE "{name}" WITH (FORCE)"#));
        sqlx::raw_sql(drop).execute(&mut postgres).await?;
    }
    let users = "SELECT rolname::TEXT FROM pg_roles WHERE starts_with(rolname, $1)";
    let users: Vec<String> = sqlx::query_scalar(users).bind(name).fetch_all(&mut postgres).await?;
    for user in users {
        sqlx::raw_sql(AssertSqlSafe(format!(r#"DROP ROLE "{user}""#)))
            .execute(&mut postgres)
            .await?;
    }
    postgres.close().await
}
