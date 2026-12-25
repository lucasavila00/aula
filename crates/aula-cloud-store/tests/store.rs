//! The errors of a database and of a bucket that do not open.

use aula_cloud_store::bucket::{Bucket, Key, Place};
use aula_cloud_store::database::open;
use url::Url;

mod support;

use support::bucket::{TestBucket, key, place};
use support::database::{Databases, password};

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
    assert!(
        error.contains("write a new name of a database in the setting `databaseUrl`"),
        "{error}"
    );
}

#[tokio::test]
async fn a_postgres_that_does_not_answer_gives_an_error_with_its_url() {
    let url = "postgres://aula@127.0.0.1:1/aula-cloud";
    let error = open(&Url::parse(url).unwrap(), "secret").await.unwrap_err().to_string();
    assert!(error.contains(url) && !error.contains("secret"), "{error}");
}

#[tokio::test]
async fn a_bucket_that_does_not_open_says_why() {
    let bucket = TestBucket::new().await;
    let opened = async |place: Place, key: Key| {
        Bucket::open(&place, &key).await.err().map(|error| error.to_string())
    };
    assert_eq!(opened(place(&bucket.0), key()).await, None);
    let missing = opened(place("not-there"), key()).await.unwrap();
    assert!(missing.starts_with("the S3 bucket not-there: cannot open it at http"), "{missing}");
    assert!(missing.contains("HTTP 404"), "{missing}");
    let wrong = Key { secret: "wrong".to_owned(), ..key() };
    let refused = opened(place(&bucket.0), wrong).await.unwrap();
    assert!(refused.contains("HTTP 403") && !refused.contains("wrong"), "{refused}");
    let nobody = Place { endpoint_url: Url::parse("http://127.0.0.1:1").unwrap(), ..place("none") };
    let down = opened(nobody, key()).await.unwrap();
    assert!(down.contains("http://127.0.0.1:1") && down.contains("refused"), "{down}");
}
