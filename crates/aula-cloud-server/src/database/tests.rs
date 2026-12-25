//! The databases of the tests: each test has its own, in the Postgres of `compose.yaml`.

use std::env;
use std::thread;

use sqlx::{AssertSqlSafe, Connection as _, PgConnection};
use tokio::runtime::Builder;
use url::Url;
use uuid::Uuid;

use super::open;

/// The variable with the URL of another Postgres, with a password. Its user can make databases.
const POSTGRES: &str = "AULA_CLOUD_TEST_POSTGRES";
/// The one of `compose.yaml`.
const COMPOSE: &str = "postgres://aula:the-password-of-the-tests@127.0.0.1:5432/postgres";

fn postgres() -> Url {
    let url = env::var(POSTGRES).unwrap_or_else(|_| COMPOSE.to_owned());
    Url::parse(&url).unwrap()
}

/// The password of each database of a test.
pub fn password() -> String {
    postgres().password().unwrap().to_owned()
}

/// The databases of one test. A server makes each one when it opens it, with its tables, as the server of an install
/// does. A drop removes them.
pub struct Databases(String);

impl Databases {
    pub async fn new() -> Self {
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
    postgres.close().await
}

#[tokio::test]
async fn a_database_with_the_tables_of_another_version_says_to_write_new_names() {
    let databases = Databases::new().await;
    let (url, password) = (databases.url("054"), password());
    open(&url, &password).await.unwrap().close().await;
    // The same text.
    let database = open(&url, &password).await.unwrap();
    // Another text of the file.
    sqlx::raw_sql(r"UPDATE _sqlx_migrations SET checksum = '\x00'")
        .execute(&database)
        .await
        .unwrap();
    database.close().await;
    let error = open(&url, &password).await.unwrap_err().to_string();
    assert!(error.contains("write a new name of a database in the setting `database`"), "{error}");
}

#[tokio::test]
async fn a_postgres_that_does_not_answer_gives_an_error_with_its_url() {
    let url = "postgres://aula@127.0.0.1:1/aula-cloud";
    let error = open(&Url::parse(url).unwrap(), "secret").await.unwrap_err().to_string();
    assert!(error.contains(url) && !error.contains("secret"), "{error}");
}
