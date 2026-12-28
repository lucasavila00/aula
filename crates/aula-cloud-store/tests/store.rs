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
