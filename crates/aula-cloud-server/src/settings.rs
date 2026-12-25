//! The settings of an install: the file `aula-cloud.jsonc`, and five variables of the environment.

use std::ffi::OsStr;
use std::fs;
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};

use aula_site::catalog::NarrationLanguage;
use jsonc_parser::ParseOptions;
use serde::Deserialize;
use url::Url;

use crate::answer::Failure;
use crate::bucket::{Key, Place};

const SECRET: &str = "OIDC_CLIENT_SECRET";
const PASSWORD: &str = "DATABASE_PASSWORD";
const S3_KEY: &str = "AWS_ACCESS_KEY_ID";
const S3_SECRET: &str = "AWS_SECRET_ACCESS_KEY";
const FORCED_ADMIN: &str = "FORCED_ADMIN_EMAIL";

/// `aula-cloud.jsonc`. The example of the image has each field.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct File {
    app: Url,
    media: Url,
    issuer: String,
    client_id: String,
    language: String,
    data: PathBuf,
    database: Url,
    repositories_folder_name: String,
    builds: PathBuf,
    s3: Place,
    speech: Url,
    limits: Limits,
    #[serde(default)]
    sources: Sources,
}

/// The limits of the install.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    /// The builds that one person starts in one hour.
    pub builds_per_person_per_hour: NonZeroU32,
    /// The builds that run at the same time. The next one waits.
    pub builds_at_once: NonZeroU32,
    /// The write tokens of git that the tool `remote` gives one person in one hour.
    pub tokens_per_person_per_hour: NonZeroU32,
    /// The MCP tool calls of one person in one hour.
    pub tool_calls_per_person_per_hour: NonZeroU32,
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
    /// The email of the person who is always an admin, in lower case.
    pub forced_admin: String,
    /// The language of the repositories that the app builds: a tag of `aula.json`.
    pub language: String,
    /// The volume of the git repositories.
    pub data: PathBuf,
    /// The URL of the Postgres database, with no password.
    pub database: Url,
    pub database_password: String,
    /// The path of the folder of the git repositories, in `data`.
    pub repositories: PathBuf,
    /// The volume of what only the builds use, and can make again: the results, the speech and the aula programs.
    pub builds: PathBuf,
    /// The S3 bucket of the files that the viewers load.
    pub s3: Place,
    pub s3_key: Key,
    /// The URL of the server that speaks the voices of Phonon (<https://github.com/lucasavila00/phonon-native-en>).
    pub speech: Url,
    pub limits: Limits,
    pub sources: Sources,
}

impl Settings {
    /// The settings of the file at `path`, and of the variables that `variable` gives.
    pub fn read(path: &Path, variable: impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let text = fs::read_to_string(path).map_err(|error| wrong(path, error))?;
        let file: File = jsonc_parser::parse_to_serde_value(&text, &ParseOptions::default())
            .map_err(|error| wrong(path, error))?;
        let app = Origin::of(&file.app)?;
        let media = Origin::of(&file.media)?;
        if app.host == media.host {
            return Err(wrong(path, "app and media must be two origins"));
        }
        let (language, english) = (&file.language, NarrationLanguage::En.tag());
        if language != english {
            let reason = format!(
                "language is \"{language}\", but aula-cloud supports only English for now: set \"language\": \"{english}\""
            );
            return Err(wrong(path, reason));
        }
        if file.database.scheme() != "postgres" || file.database.password().is_some() {
            let reason = format!(
                "database must be a URL such as postgres://aula@postgres/aula-cloud, with no password: the environment \
                 variable {PASSWORD} has it"
            );
            return Err(wrong(path, reason));
        }
        let name = &file.repositories_folder_name;
        if Path::new(name).file_name() != Some(OsStr::new(name)) {
            let reason = format!(
                "repositoriesFolderName is \"{name}\", but it must be one name in the folder of data, with no / and not \"..\""
            );
            return Err(wrong(path, reason));
        }
        let repositories = file.data.join(name);
        let necessary = |name: &str| {
            let value = variable(name).filter(|value| !value.is_empty());
            value.ok_or_else(|| format!("the environment variable {name} is not set"))
        };
        let client_secret = necessary(SECRET)?;
        let database_password = necessary(PASSWORD)?;
        let s3_key = Key { id: necessary(S3_KEY)?, secret: necessary(S3_SECRET)? };
        let forced_admin = necessary(FORCED_ADMIN)?.to_lowercase();
        Ok(Self {
            app,
            media,
            issuer: file.issuer,
            client_id: file.client_id,
            client_secret,
            forced_admin,
            language: file.language,
            data: file.data,
            database: file.database,
            database_password,
            repositories,
            builds: file.builds,
            s3: file.s3,
            s3_key,
            speech: file.speech,
            limits: file.limits,
            sources: file.sources,
        })
    }
}

fn wrong(path: &Path, reason: impl std::fmt::Display) -> Failure {
    format!("correct the settings file {}: {reason}", path.display()).into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wrong_place_of_the_data_is_refused() {
        let example = include_str!("../example/aula-cloud.jsonc");
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("aula-cloud.jsonc");
        let refused = |text: &str| {
            fs::write(&path, text).unwrap();
            let set = |_: &str| Some("set".to_owned());
            Settings::read(&path, set).err().map(|error| error.to_string())
        };
        assert_eq!(refused(example), None);
        for other in ["", ".", "..", "../data", "a/b", "a/", "/data"] {
            let line = |name| format!("\"repositoriesFolderName\": \"{name}\"");
            assert!(example.contains(&line("repositories-054")));
            let error = refused(&example.replace(&line("repositories-054"), &line(other))).unwrap();
            let says = format!("repositoriesFolderName is \"{other}\", but it must be one name");
            assert!(error.contains(&says), "{error}");
        }
        for other in ["postgres://aula:secret@postgres/aula-cloud", "file:///data/aula-cloud"] {
            let error = refused(&example.replace("postgres://aula@postgres/aula-cloud-054", other));
            let error = error.unwrap();
            assert!(error.contains("database must be a URL such as"), "{error}");
        }
    }

    #[test]
    fn the_five_variables_are_necessary() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("example/aula-cloud.jsonc");
        for missing in [SECRET, PASSWORD, S3_KEY, S3_SECRET, FORCED_ADMIN] {
            for value in [None, Some(String::new())] {
                let variable = |name: &str| {
                    if name == missing { value.clone() } else { Some("set".to_owned()) }
                };
                let error = Settings::read(&path, variable).err().unwrap().to_string();
                assert_eq!(error, format!("the environment variable {missing} is not set"));
            }
        }
        let settings = Settings::read(&path, |_| Some("Ana@Example.com".to_owned()));
        assert_eq!(settings.ok().unwrap().forced_admin, "ana@example.com");
    }
}
