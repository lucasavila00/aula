//! The S3 bucket. It has the files that never change: all that a build makes, and the files of the web app. `docs/contracts/stored-data.md` has its keys.
//!
//! An object never changes, and its name and its existence say nothing about access: the database decides who gets it.

use std::collections::HashSet;
use std::error::Error;
use std::fs::File;
use std::io;
use std::path::Path;

use aula_contract::file_name;
use aula_diagnostic::causes;
use aws_sdk_s3::Client;
use aws_sdk_s3::config::retry::RetryConfig;
use aws_sdk_s3::config::{BehaviorVersion, Credentials, Region};
use aws_sdk_s3::error::SdkError;
use aws_sdk_s3::primitives::ByteStream;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use sha2::{Digest as _, Sha256};
use tokio::time::timeout;
use url::Url;

use crate::Failure;
use crate::start::{ONE_TRY, Refused};

/// `s3` of the config: the place of the bucket.
#[derive(Clone, PartialEq, Eq, Deserialize)]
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
#[derive(Clone, Default)]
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

/// As [`file_name`], for the bytes of `file`. It blocks its thread.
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
    /// Tries one time to open the bucket at `place`.
    pub async fn open(place: &Place, key: &Key) -> Result<Self, Refused> {
        let bucket = Self { client: client(place, key), name: place.bucket_name.clone() };
        let asked = bucket.client.head_bucket().bucket(&bucket.name).send();
        let error = match timeout(ONE_TRY, asked).await {
            Ok(Ok(_)) => return Ok(bucket),
            Ok(Err(error)) => error,
            Err(_) => return Err(Refused::no_answer()),
        };
        if matches!(error, SdkError::DispatchFailure(_) | SdkError::TimeoutError(_)) {
            return Err(Refused::NotYet(causes(&error)));
        }
        // The text of the error has the id of the request.
        Err(match error.raw_response().map(|answer| answer.status().as_u16()) {
            Some(404) => Refused::NotYet("the bucket does not exist. Make it".to_owned()),
            Some(status @ 500..) => Refused::NotYet(format!("HTTP {status}")),
            _ => {
                Refused::Wrong(bucket.failed(&format!("open it at {}", place.endpoint_url), &error))
            }
        })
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

    /// The key of each object whose key starts with `prefix`.
    pub async fn list(&self, prefix: &str) -> Result<HashSet<String>, Failure> {
        let list = self.client.list_objects_v2().bucket(&self.name).prefix(prefix);
        let mut pages = list.into_paginator().send();
        let mut keys = HashSet::new();
        while let Some(page) = pages.next().await {
            let page = page.map_err(|error| self.failed(&format!("list {prefix}"), &error))?;
            keys.extend(page.contents.unwrap_or_default().into_iter().filter_map(|one| one.key));
        }
        Ok(keys)
    }

    /// Writes the object `key`.
    pub async fn put(&self, key: &str, body: ByteStream) -> Result<(), Failure> {
        let put = self.client.put_object().bucket(&self.name).key(key).body(body);
        put.send().await.map_err(|error| self.failed(&format!("write {key}"), &error))?;
        Ok(())
    }

    /// Writes `bytes` as the object `<folder>/<hash>`, and gives the hash.
    pub async fn keep(&self, folder: &str, bytes: Vec<u8>) -> Result<String, Failure> {
        let hash = file_name(&bytes);
        self.put(&format!("{folder}/{hash}"), bytes.into()).await?;
        Ok(hash)
    }

    /// The JSON file `<folder>/<hash>` of [`Bucket::keep`], which must be there.
    pub async fn kept<T: DeserializeOwned>(&self, folder: &str, hash: &str) -> Result<T, Failure> {
        Ok(serde_json::from_str(&self.text(&format!("{folder}/{hash}")).await?)?)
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
