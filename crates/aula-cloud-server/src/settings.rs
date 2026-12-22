//! The settings of an install: the file `aula-cloud.jsonc`, and the secret from the environment.

use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
use std::{env, fs};

use aula_site::catalog;
use jsonc_parser::ParseOptions;
use serde::Deserialize;
use url::Url;

use crate::answer::Failure;

const SECRET: &str = "OIDC_CLIENT_SECRET";

/// `aula-cloud.jsonc`. The example of the image has each field.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct File {
    app: Url,
    media: Url,
    issuer: String,
    client_id: String,
    data: PathBuf,
    builds: PathBuf,
    language: String,
    narration: Narration,
    limits: Limits,
    #[serde(default)]
    sources: Sources,
}

/// The server that speaks the cloud voices.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Narration {
    /// What the server is: it says which voices the install offers.
    pub provider: Provider,
    /// The URL of the server.
    pub url: Url,
}

/// A server that speaks cloud voices.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Provider {
    /// `crates/phonon-native`: the voices of Phonon.
    PhononNative,
}

/// The limits of the install.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    /// The builds that one person starts in one hour.
    pub builds_per_person_per_hour: NonZeroU32,
    /// The builds that run at the same time. The next one waits.
    pub builds_at_once: NonZeroU32,
}

/// The servers of other people that a build downloads from. The tests have their own.
#[derive(Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Sources {
    /// npm's registry. It ends with `/`.
    pub npm: Url,
    /// The releases of aula. It ends with `/`.
    pub releases: Url,
    /// The origin of aula's CDN.
    pub cdn: Url,
}

impl Default for Sources {
    fn default() -> Self {
        let url = |text| Url::parse(text).expect("a constant is a URL");
        Self {
            npm: url(aula_cloud_build::REGISTRY),
            releases: url(aula_cloud_build::RELEASES),
            cdn: url(aula_cdn::HOSTED_ORIGIN),
        }
    }
}

/// One of the two origins of an install.
pub struct Origin {
    /// For example `https://videos.example.com`.
    pub url: String,
    /// The URL of its path `/`.
    pub root: Url,
    /// The `Host` header of its requests, for example `videos.example.com` or `localhost:8787`.
    pub host: String,
}

impl Origin {
    fn of(url: &Url) -> Result<Self, Failure> {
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

/// What the server reads of the install.
pub struct Settings {
    /// The web app, MCP and git.
    pub app: Origin,
    /// The videos: the code of a video runs there.
    pub media: Origin,
    /// The OIDC issuer of the sign-in.
    pub issuer: String,
    /// The client of the app at the issuer.
    pub client_id: String,
    /// The secret of that client.
    pub client_secret: String,
    /// The volume of what nobody can make again: the database and the git repositories.
    pub data: PathBuf,
    /// The volume of what a build can make again: the stored files and the aula programs.
    pub builds: PathBuf,
    /// The language of the repositories that the app builds: a tag of `aula.json`.
    pub language: String,
    pub narration: Narration,
    pub limits: Limits,
    pub sources: Sources,
}

impl Settings {
    /// The settings of the file at `path`.
    pub fn read(path: &Path) -> Result<Self, Failure> {
        let text = fs::read_to_string(path).map_err(|error| wrong(path, error))?;
        let file: File = jsonc_parser::parse_to_serde_value(&text, &ParseOptions::default())
            .map_err(|error| wrong(path, error))?;
        let app = Origin::of(&file.app)?;
        let media = Origin::of(&file.media)?;
        if app.host == media.host {
            return Err(wrong(path, "app and media must be two origins"));
        }
        let languages: Vec<_> = catalog::languages().iter().map(|language| language.tag).collect();
        if !languages.contains(&&*file.language) {
            return Err(wrong(path, format!("language must be one of {}", languages.join(", "))));
        }
        let client_secret = env::var(SECRET).unwrap_or_default();
        if client_secret.is_empty() {
            return Err(format!("the environment variable {SECRET} is not set").into());
        }
        Ok(Self {
            app,
            media,
            issuer: file.issuer,
            client_id: file.client_id,
            client_secret,
            data: file.data,
            builds: file.builds,
            language: file.language,
            narration: file.narration,
            limits: file.limits,
            sources: file.sources,
        })
    }
}

fn wrong(path: &Path, reason: impl std::fmt::Display) -> Failure {
    format!("correct the settings file {}: {reason}", path.display()).into()
}
