//! The S3 bucket: the files that never change, which is all that a build makes. `docs/contracts/stored-data.md` has its keys.
//!
//! An object never changes, and its name and its existence say nothing about access: the database decides who gets it.

use std::error::Error;
use std::fs::File;
use std::io;
use std::path::Path;

use aula_diagnostic::causes;
use aws_sdk_s3::Client;
use aws_sdk_s3::config::retry::RetryConfig;
use aws_sdk_s3::config::{BehaviorVersion, Credentials, Region};
use aws_sdk_s3::error::SdkError;
use aws_sdk_s3::primitives::ByteStream;
use serde::Deserialize;
use sha2::{Digest as _, Sha256};
use url::Url;

use crate::Failure;

/// `s3` of the settings: the place of the bucket.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Place {
    /// The URL of the S3 server.
    pub endpoint_url: Url,
    /// Its region.
    pub region: String,
    /// The name of the bucket.
    pub bucket_name: String,
}

/// The access key of the bucket.
#[derive(Clone)]
pub struct Key {
    /// Its id.
    pub id: String,
    /// Its secret.
    pub secret: String,
}

/// The bucket.
#[derive(Clone)]
pub struct Bucket {
    client: Client,
    name: String,
}

/// An object, or a part of it, as S3 gives it.
pub struct Object {
    /// The number of the bytes of `body`.
    pub size: u64,
    /// The bytes.
    pub body: ByteStream,
}

/// The name of a file with the bytes `bytes`: their SHA-256, in hexadecimal.
pub fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// As `hash`, for the bytes of `file`. It blocks its thread.
pub fn hash_of(mut file: File) -> io::Result<String> {
    let mut digest = Sha256::new();
    io::copy(&mut file, &mut digest)?;
    Ok(format!("{:x}", digest.finalize()))
}

/// The client of the server of `place`.
pub fn client(place: &Place, key: &Key) -> Client {
    let config = aws_sdk_s3::Config::builder()
        .behavior_version(BehaviorVersion::latest())
        .endpoint_url(place.endpoint_url.as_str())
        .region(Region::new(place.region.clone()))
        .credentials_provider(Credentials::new(&key.id, &key.secret, None, None, "aula-cloud"))
        // `<endpoint>/<bucket>/<key>`: each S3 server has it.
        .force_path_style(true)
        // A failure is an error.
        .retry_config(RetryConfig::disabled())
        .build();
    Client::from_conf(config)
}

impl Bucket {
    /// The bucket at `place`, which must be there.
    pub async fn open(place: &Place, key: &Key) -> Result<Self, Failure> {
        let bucket = Self { client: client(place, key), name: place.bucket_name.clone() };
        bucket.look(&format!("open it at {}", place.endpoint_url)).await?;
        Ok(bucket)
    }

    /// Fails when the bucket is not there. S3 gives the same answer to `has` for an object that is not there and for a
    /// bucket that is not there.
    pub async fn check(&self) -> Result<(), Failure> {
        self.look("find it").await
    }

    async fn look(&self, what: &str) -> Result<(), Failure> {
        let found = self.client.head_bucket().bucket(&self.name).send().await;
        found.map_err(|error| self.failed(what, &error))?;
        Ok(())
    }

    /// Whether the bucket has the object `key`.
    pub async fn has(&self, key: &str) -> Result<bool, Failure> {
        match self.client.head_object().bucket(&self.name).key(key).send().await {
            Ok(_) => Ok(true),
            Err(error) if error.as_service_error().is_some_and(|error| error.is_not_found()) => {
                Ok(false)
            }
            Err(error) => Err(self.failed(&format!("look for {key}"), &error)),
        }
    }

    /// Writes the object `key`.
    pub async fn put(&self, key: &str, body: ByteStream) -> Result<(), Failure> {
        let put = self.client.put_object().bucket(&self.name).key(key).body(body);
        put.send().await.map_err(|error| self.failed(&format!("write {key}"), &error))?;
        Ok(())
    }

    /// Writes `bytes` as the object `<folder>/<hash>`, and gives the hash.
    pub async fn keep(&self, folder: &str, bytes: Vec<u8>) -> Result<String, Failure> {
        let hash = hash(&bytes);
        self.put(&format!("{folder}/{hash}"), bytes.into()).await?;
        Ok(hash)
    }

    /// Writes the file at `path` as the object `key`, as a stream.
    pub async fn put_file(&self, key: &str, path: &Path) -> Result<(), Failure> {
        self.put(key, ByteStream::from_path(path).await?).await
    }

    /// The object `key`, or its bytes from the first one to the last one of `range`. `None`: there is no such object.
    pub async fn get(
        &self,
        key: &str,
        range: Option<(u64, u64)>,
    ) -> Result<Option<Object>, Failure> {
        let range = range.map(|(first, last)| format!("bytes={first}-{last}"));
        let get = self.client.get_object().bucket(&self.name).key(key).set_range(range);
        let object = match get.send().await {
            Ok(object) => object,
            Err(error) if error.as_service_error().is_some_and(|error| error.is_no_such_key()) => {
                return Ok(None);
            }
            Err(error) => return Err(self.failed(&format!("read {key}"), &error)),
        };
        let size = object.content_length.ok_or("S3 gave no Content-Length")?;
        Ok(Some(Object { size: size.try_into()?, body: object.body }))
    }

    /// The text of the object `key`, which must be there.
    pub async fn text(&self, key: &str) -> Result<String, Failure> {
        let object = self.get(key, None).await?;
        let object = object.ok_or_else(|| format!("the bucket {} has no {key}", self.name))?;
        Ok(String::from_utf8(object.body.collect().await?.to_vec())?)
    }

    fn failed<E: Error + 'static>(&self, what: &str, error: &SdkError<E>) -> Failure {
        let status = error.raw_response().map(|answer| format!("HTTP {}, ", answer.status()));
        let (name, status) = (&self.name, status.unwrap_or_default());
        format!("the S3 bucket {name}: cannot {what}: {status}{}", causes(error)).into()
    }
}
