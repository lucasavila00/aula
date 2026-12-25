//! The settings of the frontend server: its settings file, and five variables of the environment.

use std::num::NonZeroU32;
use std::path::Path;

use aula_cloud_store::bucket::Place;
use aula_cloud_store::settings::{Access, Origin, check_language, necessary, read};
use aula_contract::NarrationLanguage;
use serde::Deserialize;
use url::Url;

use crate::answer::Failure;

const SECRET: &str = "OIDC_CLIENT_SECRET";
const FORCED_ADMIN: &str = "FORCED_ADMIN_EMAIL";

/// The settings file. The example of the image has each field.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct File {
    app: Url,
    issuer: String,
    client_id: String,
    language: NarrationLanguage,
    database: Url,
    s3: Place,
    git_build: Url,
    limits: Limits,
    #[serde(default)]
    sources: Sources,
}

/// The limits of the requests.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    /// The write tokens of git that the tool `remote` gives one person in one hour.
    pub tokens_per_person_per_hour: NonZeroU32,
    /// The MCP tool calls of one person in one hour.
    pub tool_calls_per_person_per_hour: NonZeroU32,
}

/// The servers of other people. The tests have their own.
#[derive(Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Sources {
    /// The origin of aula's CDN.
    pub cdn: Url,
}

impl Default for Sources {
    fn default() -> Self {
        Self { cdn: Url::parse(aula_cdn::HOSTED_ORIGIN).expect("a constant is a URL") }
    }
}

/// What the server reads of the install.
pub struct Settings {
    /// The web app, the videos, MCP and git.
    pub app: Origin,
    /// The OIDC issuer of the sign-in.
    pub issuer: String,
    /// The client of the app at the issuer.
    pub client_id: String,
    /// The secret of that client.
    pub client_secret: String,
    /// The email of the person who is always an admin, in lower case.
    pub forced_admin: String,
    /// The language of the repositories that the app builds.
    pub language: NarrationLanguage,
    /// The database and the bucket.
    pub access: Access,
    /// The URL of the git + build server.
    pub git_build: Url,
    pub limits: Limits,
    pub sources: Sources,
}

impl Settings {
    /// The settings of the file at `path`, and of the variables that `variable` gives.
    pub fn read(path: &Path, variable: impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let file: File = read(path)?;
        let app = Origin::of(&file.app)?;
        check_language(path, file.language)?;
        Ok(Self {
            app,
            issuer: file.issuer,
            client_id: file.client_id,
            client_secret: necessary(&variable, SECRET)?,
            forced_admin: necessary(&variable, FORCED_ADMIN)?.to_lowercase(),
            language: file.language,
            access: Access::of(path, file.database, file.s3, &variable)?,
            git_build: file.git_build,
            limits: file.limits,
            sources: file.sources,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_five_variables_are_necessary() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("example/aula-cloud-bff.jsonc");
        let names = [
            SECRET,
            FORCED_ADMIN,
            "DATABASE_PASSWORD",
            "AWS_ACCESS_KEY_ID",
            "AWS_SECRET_ACCESS_KEY",
        ];
        for missing in names {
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
