//! What the settings files of the two servers have in common: the origin of the app, the database and the bucket.

use std::fmt::Display;
use std::fs;
use std::path::Path;

use aula_site::catalog::NarrationLanguage;
use jsonc_parser::ParseOptions;
use serde::de::DeserializeOwned;
use url::Url;

use crate::Failure;
use crate::bucket::{Key, Place};

const PASSWORD: &str = "DATABASE_PASSWORD";
const S3_KEY: &str = "AWS_ACCESS_KEY_ID";
const S3_SECRET: &str = "AWS_SECRET_ACCESS_KEY";

/// The origin of an install.
pub struct Origin {
    /// For example `https://videos.example.com`.
    pub url: String,
    /// The URL of its path `/`.
    pub root: Url,
    /// The `Host` header of its requests, for example `videos.example.com` or `localhost:8787`.
    pub host: String,
}

impl Origin {
    /// The origin of `url`.
    ///
    /// # Errors
    ///
    /// `url` is not an http or https URL.
    pub fn of(url: &Url) -> Result<Self, Failure> {
        let origin = url.origin().ascii_serialization();
        let host = origin.strip_prefix("https://").or_else(|| origin.strip_prefix("http://"));
        let host = host.ok_or_else(|| format!("{url} is not an http or https URL"))?.to_owned();
        Ok(Self { root: Url::parse(&origin)?, url: origin, host })
    }

    /// Whether browsers reach it with TLS.
    pub fn secure(&self) -> bool {
        self.url.starts_with("https:")
    }
}

/// The database and the bucket, with their secrets.
pub struct Access {
    /// The URL of the Postgres database, with no password.
    pub database_url: Url,
    /// Its password.
    pub password: String,
    /// The S3 bucket of the files that the viewers load.
    pub s3: Place,
    /// Its access key.
    pub key: Key,
}

impl Access {
    /// The access to `databaseUrl` and `s3` of the settings file at `path`, with the secrets that `variable` gives.
    ///
    /// # Errors
    ///
    /// The URL is not one of Postgres, or a secret is missing.
    pub fn of(
        path: &Path,
        database_url: Url,
        s3: Place,
        variable: &impl Fn(&str) -> Option<String>,
    ) -> Result<Self, Failure> {
        if database_url.scheme() != "postgres" || database_url.password().is_some() {
            let reason = format!(
                "databaseUrl must be a URL such as postgres://aula@postgres/aula-cloud, with no password: the environment \
                 variable {PASSWORD} has it"
            );
            return Err(wrong(path, reason));
        }
        let password = necessary(variable, PASSWORD)?;
        let key = Key { id: necessary(variable, S3_KEY)?, secret: necessary(variable, S3_SECRET)? };
        Ok(Self { database_url, password, s3, key })
    }
}

/// The value of the environment variable `name`, which `variable` gives.
///
/// # Errors
///
/// It is not set, or empty.
pub fn necessary(
    variable: &impl Fn(&str) -> Option<String>,
    name: &str,
) -> Result<String, Failure> {
    let value = variable(name).filter(|value| !value.is_empty());
    Ok(value.ok_or_else(|| format!("the environment variable {name} is not set"))?)
}

/// The settings file at `path`.
///
/// # Errors
///
/// It cannot be read, or it is not a `T`.
pub fn read<T: DeserializeOwned>(path: &Path) -> Result<T, Failure> {
    let text = fs::read_to_string(path).map_err(|error| wrong(path, error))?;
    jsonc_parser::parse_to_serde_value(&text, &ParseOptions::default())
        .map_err(|error| wrong(path, error))
}

/// Refuses each `videoLanguage` of the settings but English.
///
/// # Errors
///
/// It is another one.
pub fn check_language(path: &Path, language: &str) -> Result<(), Failure> {
    let english = NarrationLanguage::En.tag();
    if language == english {
        return Ok(());
    }
    let reason = format!(
        "videoLanguage is \"{language}\", but aula-cloud supports only English for now: set \"videoLanguage\": \"{english}\""
    );
    Err(wrong(path, reason))
}

/// The error of a setting of the file at `path`.
pub fn wrong(path: &Path, reason: impl Display) -> Failure {
    format!("correct the settings file {}: {reason}", path.display()).into()
}
