//! The buckets of the tests: each test has its own, in the S3 server of `compose.yaml`.

use std::env;
use std::thread;

use crate::bucket::{BucketKey, BucketPlace, client};
use aws_sdk_s3::types::{Delete, ObjectIdentifier};
use tokio::runtime::Builder;
use url::Url;
use uuid::Uuid;

/// The variable with the URL of another S3 server, which has the same access key.
const S3: &str = "AULA_CLOUD_TEST_S3";
/// The one of `compose.yaml`.
const COMPOSE: &str = "http://127.0.0.1:7070";

/// The access key of the S3 server of the tests.
pub fn key() -> BucketKey {
    BucketKey { id: "aula".to_owned(), secret: "the-password-of-the-tests".to_owned() }
}

/// The place of the bucket `bucket` of a test.
pub fn place(bucket: &str) -> BucketPlace {
    let endpoint = env::var(S3).unwrap_or_else(|_| COMPOSE.to_owned());
    BucketPlace {
        endpoint_url: Url::parse(&endpoint).unwrap(),
        region: "us-east-1".to_owned(),
        bucket_name: bucket.to_owned(),
    }
}

/// The bucket of one test. A drop removes it.
pub struct TestBucket(pub String);

impl TestBucket {
    /// Makes the bucket.
    pub async fn new() -> Self {
        let name = format!("test-{}", Uuid::new_v4());
        let made = client(&place(&name), &key()).create_bucket().bucket(&name).send().await;
        made.unwrap_or_else(|error| {
            panic!(
                "the tests need an S3 server: run `docker compose up --detach --wait postgres s3`, or give the URL \
                 of another one in {S3} ({})",
                aula_diagnostic::causes(&error)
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
        let keys = listed
            .contents()
            .iter()
            .map(|object| ObjectIdentifier::builder().key(object.key().unwrap()).build().unwrap());
        let all = Delete::builder().set_objects(Some(keys.collect())).build().unwrap();
        client.delete_objects().bucket(name).delete(all).send().await.unwrap();
    }
    client.delete_bucket().bucket(name).send().await.unwrap();
}
