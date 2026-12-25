//! The buckets of the tests: each test has its own, in the S3 server of `compose.yaml`.

use std::env;
use std::thread;

use tokio::runtime::Builder;
use url::Url;
use uuid::Uuid;

use super::{Bucket, Key, Place, client};

/// The variable with the URL of another S3 server, which has the same access key.
const S3: &str = "AULA_CLOUD_TEST_S3";
/// The one of `compose.yaml`.
const COMPOSE: &str = "http://127.0.0.1:7070";

/// The access key of the S3 server of the tests.
pub fn key() -> Key {
    Key { id: "aula".to_owned(), secret: "the-password-of-the-tests".to_owned() }
}

/// The place of the bucket `bucket` of a test.
pub fn place(bucket: &str) -> Place {
    let endpoint = env::var(S3).unwrap_or_else(|_| COMPOSE.to_owned());
    Place {
        endpoint: Url::parse(&endpoint).unwrap(),
        region: "us-east-1".to_owned(),
        bucket: bucket.to_owned(),
    }
}

/// The bucket of one test. A drop removes it.
pub struct TestBucket(pub String);

impl TestBucket {
    pub async fn new() -> Self {
        let name = format!("test-{}", Uuid::new_v4());
        let made = client(&place(&name), &key()).create_bucket().bucket(&name).send().await;
        made.unwrap_or_else(|error| {
            panic!(
                "the tests need an S3 server: run `docker compose up --detach --wait postgres s3`, or give the URL \
                 of another one in {S3} ({})",
                aula_cloud_build::causes(&error)
            )
        });
        Self(name)
    }
}

impl Drop for TestBucket {
    fn drop(&mut self) {
        let name = self.0.clone();
        let removed = thread::spawn(move || {
            let runtime = Builder::new_current_thread().enable_all().build().unwrap();
            runtime.block_on(remove(&name));
        });
        // A panic in a drop would hide the error of the test: the thread wrote its own.
        let _ = removed.join();
    }
}

async fn remove(name: &str) {
    let client = client(&place(name), &key());
    loop {
        let listed = client.list_objects_v2().bucket(name).send().await.unwrap();
        if listed.contents().is_empty() {
            break;
        }
        for object in listed.contents() {
            let delete = client.delete_object().bucket(name).key(object.key().unwrap());
            delete.send().await.unwrap();
        }
    }
    client.delete_bucket().bucket(name).send().await.unwrap();
}

#[tokio::test]
async fn a_bucket_that_does_not_open_says_why() {
    let bucket = TestBucket::new().await;
    let open = async |place: Place, key: Key| {
        Bucket::open(&place, &key).await.err().map(|error| error.to_string())
    };
    assert_eq!(open(place(&bucket.0), key()).await, None);
    let missing = open(place("not-there"), key()).await.unwrap();
    assert!(missing.starts_with("the S3 bucket not-there: cannot open it at http"), "{missing}");
    assert!(missing.contains("HTTP 404"), "{missing}");
    let wrong = Key { secret: "wrong".to_owned(), ..key() };
    let refused = open(place(&bucket.0), wrong).await.unwrap();
    assert!(refused.contains("HTTP 403") && !refused.contains("wrong"), "{refused}");
    let nobody = Place { endpoint: Url::parse("http://127.0.0.1:1").unwrap(), ..place("none") };
    let down = open(nobody, key()).await.unwrap();
    assert!(down.contains("http://127.0.0.1:1") && down.contains("refused"), "{down}");
}
