//! What the reads of the config files of the two servers have in common, and the secrets of the database and the bucket.

use std::fmt::Display;
use std::fs;
use std::path::Path;

use aula_contract::settings_file;
use aula_site::catalog::NarrationLanguage;
use serde::de::{DeserializeOwned, Error as _};
use serde::{Deserialize, Deserializer};
use serde_json::Value;
use url::Url;

use crate::Failure;
use crate::bucket::Key;

const PASSWORD: &str = "DATABASE_PASSWORD";
const S3_KEY: &str = "AWS_ACCESS_KEY_ID";
const S3_SECRET: &str = "AWS_SECRET_ACCESS_KEY";

/// Values that are not in a config file.
pub struct Elsewhere {
    /// Where they are, for example `aula-cloud-bff.jsonc`.
    pub place: &'static str,
    /// The names of the values, for example `cdnUrl` and `limits.buildsAtOnce`.
    pub names: &'static [&'static str],
}

/// The settings: what an install admin changes in the web app (`crate::settings::Settings`).
pub const ON_THE_PAGE: Elsewhere = Elsewhere {
    place: "the page Settings of the Install Admin Panel",
    names: &[
        "agentSetups",
        "autoJoinOrg",
        "canCreateOrgs",
        "limits.buildsPerPersonPerHour",
        "limits.gitTokensPerPersonPerHour",
        "limits.maxFileMegabytes",
        "limits.maxProjectMediaMegabytes",
        "limits.mcpToolCallsPerPersonPerHour",
        "limits.speechCallsPerPersonPerHour",
        "limits.speechDollarsPerPersonPerDay",
        "limits.speechDollarsPerPersonPerHour",
        "limits.speechDollarsPerPersonPerWeek",
    ],
};

/// The config file at `path`. `elsewhere` has the values that are at another place.
///
/// # Errors
///
/// It cannot be read, a value is wrong or missing, or it has a value of `elsewhere`.
pub fn read<T: DeserializeOwned>(path: &Path, elsewhere: &[Elsewhere]) -> Result<T, Failure> {
    let text = fs::read_to_string(path).map_err(|error| wrong(path, error))?;
    let all: Value = settings_file::read(&text).map_err(|error| wrong(path, error))?;
    let has = |name: &str| all.pointer(&format!("/{}", name.replace('.', "/"))).is_some();
    let found = elsewhere.iter().filter_map(|Elsewhere { place, names }| {
        let found: Vec<_> = names.iter().copied().filter(|name| has(name)).collect();
        (!found.is_empty()).then(|| format!("only {place} has {}", found.join(", ")))
    });
    let found: Vec<_> = found.collect();
    if !found.is_empty() {
        return Err(wrong(path, format!("remove what is at another place: {}", found.join("; "))));
    }
    settings_file::read(&text).map_err(|error| wrong(path, error))
}

/// `videoLanguage` of a config file.
///
/// # Errors
///
/// It is not English.
pub fn video_language<'de, D: Deserializer<'de>>(from: D) -> Result<NarrationLanguage, D::Error> {
    let language = NarrationLanguage::deserialize(from)?;
    if language == NarrationLanguage::En {
        return Ok(language);
    }
    Err(D::Error::custom(format!(
        "it is \"{}\", but aula-cloud supports only English for now: set \"videoLanguage\": \"en\"",
        language.tag()
    )))
}

/// `databaseUrl` of a config file.
///
/// # Errors
///
/// It is not a URL of Postgres, or it has a password.
pub fn database_url<'de, D: Deserializer<'de>>(from: D) -> Result<Url, D::Error> {
    let url = Url::deserialize(from)?;
    let has_password =
        url.password().is_some() || url.query_pairs().any(|(name, _)| name == "password");
    if url.scheme() == "postgres" && !has_password {
        return Ok(url);
    }
    Err(D::Error::custom(format!(
        "it must be a URL such as postgres://aula@postgres/aula-cloud, with no password: the environment variable \
         {PASSWORD} has it"
    )))
}

/// The origin of an install.
#[derive(Clone, PartialEq, Eq, Deserialize)]
#[serde(try_from = "Url")]
pub struct Origin {
    /// For example `https://videos.example.com`.
    pub url: String,
    /// The URL of its path `/`.
    pub root: Url,
    /// The `Host` header of its requests, for example `videos.example.com` or `localhost:8787`.
    pub host: String,
}

impl TryFrom<Url> for Origin {
    type Error = Failure;

    fn try_from(url: Url) -> Result<Self, Failure> {
        let origin = url.origin().ascii_serialization();
        let host = origin.strip_prefix("https://").or_else(|| origin.strip_prefix("http://"));
        let host = host.ok_or_else(|| format!("{url} is not an http or https URL"))?.to_owned();
        Ok(Self { root: Url::parse(&origin)?, url: origin, host })
    }
}

impl Origin {
    /// Whether browsers reach it with TLS.
    pub fn secure(&self) -> bool {
        self.url.starts_with("https:")
    }
}

/// The secrets of the database and the bucket. The config file does not have them.
#[derive(Default)]
pub struct Secrets {
    /// The password of the database.
    pub password: String,
    /// The access key of the bucket.
    pub key: Key,
}

impl Secrets {
    /// The secrets that `variable` gives.
    ///
    /// # Errors
    ///
    /// One is missing.
    pub fn read(variable: &impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let password = necessary(variable, PASSWORD)?;
        let key = Key { id: necessary(variable, S3_KEY)?, secret: necessary(variable, S3_SECRET)? };
        Ok(Self { password, key })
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

/// The error of a value of the file at `path`.
pub fn wrong(path: &Path, reason: impl Display) -> Failure {
    format!("correct the config file {}: {reason}", path.display()).into()
}
