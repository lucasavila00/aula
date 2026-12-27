//! The settings file of an install, which the two servers read, and the secrets of the database and the bucket.

use std::fmt::Display;
use std::fs;
use std::num::{NonZeroU16, NonZeroU32};
use std::path::{Path, PathBuf};

use aula_contract::settings_file;
use aula_results::CacheLimits;
use aula_site::catalog::NarrationLanguage;
use serde::Deserialize;
use url::Url;

use crate::Failure;
use crate::bucket::{Key, Place};

const PASSWORD: &str = "DATABASE_PASSWORD";
const S3_KEY: &str = "AWS_ACCESS_KEY_ID";
const S3_SECRET: &str = "AWS_SECRET_ACCESS_KEY";

/// The settings file of an install. The two servers read it. `example/aula-cloud.jsonc` has each field.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct File {
    /// The app: the web app, the videos, MCP and git.
    pub app_url: Origin,
    /// The language of the projects that the app builds.
    pub video_language: NarrationLanguage,
    /// The Postgres database, with no password.
    pub database_url: Url,
    /// The bucket of the files that the viewers load.
    pub s3: Place,
    /// For the frontend server: the spaces, and how people sign in to each one.
    pub space_manager: SpaceManager,
    /// For the frontend server: the git + build server.
    pub git_build_url: Url,
    /// For the git + build server: the volume of the git repositories.
    pub data_folder: PathBuf,
    /// For the git + build server: the name of the folder of the git repositories, in `data_folder`.
    pub repositories_folder_name: String,
    /// For the git + build server: the volume of what only the builds use, and can make again.
    pub builds_folder: PathBuf,
    /// For the git + build server: the limits of the folders of the asset cache in `builds_folder`.
    pub cache: CacheLimits,
    /// For the git + build server: the speech server, which speaks each voice that is not of aula. With none, the install has only the voices of aula.
    pub speech_server_url: Option<Url>,
    /// The limits of the install.
    pub limits: Limits,
    /// For the frontend server: the origin of aula's CDN.
    pub cdn_url: Url,
    /// For the git + build server: npm's registry. It ends with `/`.
    pub npm_registry_url: Url,
}

/// Where the spaces of an install come from.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, tag = "kind", rename_all = "camelCase")]
pub enum SpaceManager {
    /// The settings file has each space. Each person who signs in with the provider of a space is a member of it.
    Static {
        /// One or more.
        spaces: Vec<Space>,
    },
}

/// A space of the settings file.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Space {
    /// The first part of each path of the space. It never changes.
    pub address: String,
    /// What people read.
    pub name: String,
    /// The email of the person who is always an admin of the space.
    pub forced_admin_email: String,
    /// How people sign in.
    pub sso: Sso,
}

/// The OIDC provider of a space.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Sso {
    /// The OIDC issuer.
    pub issuer_url: String,
    /// The client of the app at the issuer.
    pub client_id: String,
    /// The name of the environment variable that has the secret of the client.
    pub client_secret_variable: String,
}

/// The limits of an install.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    /// The write tokens of git that the tool `remote` gives one person in one hour.
    pub git_tokens_per_person_per_hour: NonZeroU32,
    /// The MCP tool calls of one person in one hour.
    pub mcp_tool_calls_per_person_per_hour: NonZeroU32,
    /// The builds that one person starts in one hour.
    pub builds_per_person_per_hour: NonZeroU32,
    /// The builds that run at the same time. The next one waits.
    pub builds_at_once: NonZeroU32,
    /// The sentences that the whole install asks of the speech server at the same time. The next one waits.
    pub speech_requests_at_once: NonZeroU32,
    /// The days that people can download an MP4 file.
    pub export_days: NonZeroU16,
    /// The clips and the pictures of all the videos of a project together, in 10^6 bytes.
    pub max_project_media_megabytes: NonZeroU32,
    /// The largest file in a push, in 10^6 bytes.
    pub max_file_megabytes: NonZeroU32,
}

impl File {
    /// The settings file at `path`.
    ///
    /// # Errors
    ///
    /// It cannot be read, a setting is wrong or missing, or its language is not English.
    pub fn read(path: &Path) -> Result<Self, Failure> {
        let text = fs::read_to_string(path).map_err(|error| wrong(path, error))?;
        let file: Self = settings_file::read(&text).map_err(|error| wrong(path, error))?;
        if file.video_language != NarrationLanguage::En {
            let reason = format!(
                "videoLanguage is \"{}\", but aula-cloud supports only English for now: set \"videoLanguage\": \"en\"",
                file.video_language.tag()
            );
            return Err(wrong(path, reason));
        }
        Ok(file)
    }
}

/// The origin of an install.
#[derive(Deserialize)]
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

/// The error of a setting of the file at `path`.
pub fn wrong(path: &Path, reason: impl Display) -> Failure {
    format!("correct the settings file {}: {reason}", path.display()).into()
}
