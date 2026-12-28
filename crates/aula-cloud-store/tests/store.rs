//! A database and a bucket that do not open, or not yet.

use std::time::Duration;

use aula_cloud_store::bucket::{Bucket, Key, Place};
use aula_cloud_store::database::open;
use aula_cloud_store::settings::Secrets;
use aula_cloud_store::{Refused, Store};
use sqlx::{AssertSqlSafe, Connection as _, PgConnection};
use tokio::time::sleep;
use url::Url;

mod support;

use support::bucket::{TestBucket, key, place};
use support::database::{Databases, password, postgres};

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
    let error = wrong(open(&url, &password).await);
    assert!(
        error.contains("write a new name of a database in the setting `databaseUrl`"),
        "{error}"
    );
}

/// The rows of a database that only the first file made: three drafts, of which one is published and one is closed. The
/// open one has two pushes and a comment, and the head of the closed one has no build.
const OLD_ROWS: &str = "
    INSERT INTO people (id, email) VALUES ('ana', 'ana@example.com');
    INSERT INTO orgs (id, name) VALUES ('acme', 'Acme');
    INSERT INTO projects (id, org, name) VALUES ('p', 'acme', 'Finance');
    INSERT INTO drafts (project, branch, name, head, pushed_by, pushed_at, closed_at) VALUES
      ('p', 'published', 'Bonds', 'b1', 'ana', '2026-12-01', NULL),
      ('p', 'open', 'Loans', 'o2', 'ana', '2026-12-03', NULL),
      ('p', 'closed', 'Shares', 'c1', NULL, '2026-12-04', '2026-12-05');
    INSERT INTO versions (project, number, commit, draft, source, title, published_by, published_at, summary)
      VALUES ('p', 1, 'm1', 'published', 'b1', 'Bonds', 'ana', '2026-12-02', '1 video: 1 new.');
    INSERT INTO tasks (project, kind, key) VALUES ('p', 'build', 'b1'), ('p', 'build', 'o1'), ('p', 'build', 'o2');
    INSERT INTO builds (task, branch, commit, subject, site) VALUES
      (1, 'published', 'b1', 'Add bonds', 'site'), (2, 'open', 'o1', 'Add loans', 'site'), (3, 'open', 'o2', 'Fix loans', NULL);
    INSERT INTO runs (task, asked_by, platform, state, created_at, ended_at) VALUES
      (1, 'ana', 'mcp', 'passed', '2026-12-01', '2026-12-01'), (2, 'ana', 'mcp', 'failed', '2026-12-02', '2026-12-02'),
      (2, 'ana', 'web', 'passed', '2026-12-04', '2026-12-04'), (3, 'ana', 'mcp', 'failed', '2026-12-03', '2026-12-03');
    INSERT INTO draft_threads (id, project, branch, open) VALUES ('t', 'p', 'open', TRUE);
    INSERT INTO draft_messages (thread, person, platform, at, text, commit, did)
      VALUES ('t', 'ana', 'web', '2026-12-02', 'Slower.', 'o1', 'open');
";

#[tokio::test]
async fn a_database_of_the_first_file_keeps_its_rows() {
    let databases = Databases::new().await;
    let (url, password) = (databases.url("055"), password());
    let mut old = postgres();
    let make = AssertSqlSafe(format!(r#"CREATE DATABASE "{}""#, &url.path()[1..]));
    let mut server = PgConnection::connect(old.as_str()).await.unwrap();
    sqlx::raw_sql(make).execute(&mut server).await.unwrap();
    old.set_path(url.path());
    let mut old = PgConnection::connect(old.as_str()).await.unwrap();
    sqlx::migrate!().run_to(1, &mut old).await.unwrap();
    sqlx::raw_sql(OLD_ROWS).execute(&mut old).await.unwrap();
    let rows = "SELECT concat_ws(' ', (SELECT count(*) FROM people), (SELECT count(*) FROM projects),
        (SELECT count(*) FROM drafts), (SELECT count(*) FROM versions), (SELECT count(*) FROM builds),
        (SELECT count(*) FROM runs), (SELECT count(*) FROM draft_messages))";
    let before: String = sqlx::query_scalar(rows).fetch_one(&mut old).await.unwrap();
    assert_eq!(before, "1 1 3 1 3 4 1");
    old.close().await.unwrap();

    let database = open(&url, &password).await.unwrap();
    let after: String = sqlx::query_scalar(rows).fetch_one(&database).await.unwrap();
    assert_eq!(after, before);
    let revisions = "SELECT concat_ws(' ', branch, number, commit, pushed_by, to_char(pushed_at, 'DD'), subject)
        FROM revisions ORDER BY branch, number";
    let revisions: Vec<String> = sqlx::query_scalar(revisions).fetch_all(&database).await.unwrap();
    assert_eq!(
        revisions,
        [
            "closed 1 c1 04 Shares",
            "open 1 o1 ana 02 Add loans",
            "open 2 o2 ana 03 Fix loans",
            "published 1 b1 ana 01 Add bonds"
        ]
    );
}

#[tokio::test]
async fn a_postgres_that_does_not_answer_can_come_later() {
    let url = Url::parse("postgres://aula@127.0.0.1:1/aula-cloud").unwrap();
    assert!(not_yet(open(&url, "secret").await).contains("refused"));
}

#[tokio::test]
async fn a_wrong_password_is_wrong() {
    let url = Databases::new().await.url("054");
    let error = wrong(open(&url, "secret").await);
    assert!(error.contains(url.as_str()) && !error.contains("secret"), "{error}");
}

#[tokio::test]
async fn a_server_waits_for_a_database_that_its_user_cannot_make() {
    let databases = Databases::new().await;
    let mut url = databases.url("054");
    let user = databases.url("user").path()[1..].to_owned();
    let name = url.path()[1..].to_owned();
    let mut postgres = PgConnection::connect(postgres().as_str()).await.unwrap();
    let make = format!(r#"CREATE ROLE "{user}" LOGIN PASSWORD '{}'"#, password());
    sqlx::raw_sql(AssertSqlSafe(make)).execute(&mut postgres).await.unwrap();
    url.set_username(&user).unwrap();

    let says = format!(
        "the database \"{name}\" does not exist, and the user \"{user}\" cannot make it (permission denied to create \
         database). Make the database \"{name}\" with the owner \"{user}\", or give the user the right to make it: \
         ALTER ROLE \"{user}\" CREATEDB"
    );
    assert_eq!(not_yet(open(&url, &password()).await), says);

    let bucket = TestBucket::new().await;
    let (place, secrets) = (place(&bucket.0), secrets());
    let make = async {
        sleep(Duration::from_secs(1)).await;
        let make = AssertSqlSafe(format!(r#"CREATE DATABASE "{name}" OWNER "{user}""#));
        sqlx::raw_sql(make).execute(&mut postgres).await.unwrap();
    };
    let (store, ()) = tokio::join!(Store::open(&url, &place, &secrets), make);
    store.unwrap().s2s_token().await.unwrap();
}

#[tokio::test]
async fn two_servers_make_a_new_database_at_the_same_time() {
    let (databases, bucket) = (Databases::new().await, TestBucket::new().await);
    let (url, place, secrets) = (databases.url("054"), place(&bucket.0), secrets());
    let open = || Store::open(&url, &place, &secrets);
    let (one, two) = tokio::join!(open(), open());
    assert_eq!(one.unwrap().s2s_token().await.unwrap(), two.unwrap().s2s_token().await.unwrap());
}

#[tokio::test]
async fn a_bucket_that_does_not_open_says_why() {
    let bucket = TestBucket::new().await;
    assert!(Bucket::open(&place(&bucket.0), &key()).await.is_ok());
    let missing = Bucket::open(&place("not-there"), &key()).await;
    assert_eq!(not_yet(missing), "the bucket does not exist. Make it");
    let nobody = Place { endpoint_url: Url::parse("http://127.0.0.1:1").unwrap(), ..place("none") };
    assert!(not_yet(Bucket::open(&nobody, &key()).await).contains("refused"));
    let key = Key { secret: "wrong".to_owned(), ..key() };
    let error = wrong(Bucket::open(&place(&bucket.0), &key).await);
    assert!(error.contains("HTTP 403") && !error.contains("wrong"), "{error}");
}

/// The reason of a try that can open later.
fn not_yet<T>(tried: Result<T, Refused>) -> String {
    match tried {
        Err(Refused::NotYet(reason)) => reason,
        Err(Refused::Wrong(error)) => panic!("it is wrong: {error}"),
        Ok(_) => panic!("it opens"),
    }
}

/// The error of a try that a wait does not help.
fn wrong<T>(tried: Result<T, Refused>) -> String {
    match tried {
        Err(Refused::Wrong(error)) => error.to_string(),
        Err(Refused::NotYet(reason)) => panic!("it can open later: {reason}"),
        Ok(_) => panic!("it opens"),
    }
}

/// The secrets of the Postgres and the S3 server of the tests.
fn secrets() -> Secrets {
    Secrets { password: password(), key: key() }
}
