//! The settings of the frontend server: the settings file of the install, and six variables of the environment.

use std::path::Path;

use aula_cloud_store::settings::{Access, File, Limits, Origin, necessary};
use aula_contract::NarrationLanguage;
use url::Url;

use crate::answer::Failure;

const SECRET: &str = "OIDC_CLIENT_SECRET";
const SIGNING_SECRET: &str = "TOKEN_SIGNING_SECRET";
const FORCED_ADMIN: &str = "FORCED_ADMIN_EMAIL";

/// What the server reads of the install.
pub struct Settings {
    /// The web app, the videos, MCP and git.
    pub app_url: Origin,
    /// The OIDC issuer of the sign-in.
    pub oidc_issuer_url: String,
    /// The client of the app at the issuer.
    pub oidc_client_id: String,
    /// The secret of that client. Only the requests to the issuer use it.
    pub client_secret: String,
    /// The secret of the install: the keys of all that the server seals or signs come from it.
    pub token_signing_secret: String,
    /// The email of the person who is always an admin, in lower case.
    pub forced_admin: String,
    /// The language of the projects that the app builds.
    pub video_language: NarrationLanguage,
    /// The database and the bucket.
    pub access: Access,
    /// The URL of the git + build server.
    pub git_build_url: Url,
    /// The URL of the speech server: the tool `voices` gives its voices.
    pub speech_server_url: Option<Url>,
    pub limits: Limits,
    /// The origin of aula's CDN.
    pub cdn_url: Url,
}

impl Settings {
    /// The settings of the file at `path`, and of the variables that `variable` gives.
    pub fn read(path: &Path, variable: impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let file = File::read(path)?;
        let hosted = || Url::parse(aula_cdn::HOSTED_ORIGIN).expect("a constant is a URL");
        Ok(Self {
            app_url: file.app_url,
            oidc_issuer_url: file.oidc_issuer_url,
            oidc_client_id: file.oidc_client_id,
            client_secret: necessary(&variable, SECRET)?,
            token_signing_secret: signing_secret(&variable)?,
            forced_admin: necessary(&variable, FORCED_ADMIN)?.to_lowercase(),
            video_language: file.video_language,
            access: Access::of(path, file.database_url, file.s3, &variable)?,
            git_build_url: file.git_build_url,
            speech_server_url: file.speech_server_url,
            limits: file.limits,
            cdn_url: file.cdn_url.unwrap_or_else(hosted),
        })
    }
}

/// The secret of the install. One that is short is easy to guess.
fn signing_secret(variable: &impl Fn(&str) -> Option<String>) -> Result<String, Failure> {
    let secret = variable(SIGNING_SECRET).filter(|secret| secret.chars().count() >= 32);
    Ok(secret.ok_or_else(|| {
        format!(
            "the environment variable {SIGNING_SECRET} must have 32 characters or more: make one with \
             `openssl rand -base64 32`"
        )
    })?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LONG: &str = "Ana@Example.com, 32 characters!!";

    #[test]
    fn the_six_variables_are_necessary() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../aula-cloud-store/example/aula-cloud.jsonc");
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
                    if name == missing { value.clone() } else { Some(LONG.to_owned()) }
                };
                let error = Settings::read(&path, variable).err().unwrap().to_string();
                assert_eq!(error, format!("the environment variable {missing} is not set"));
            }
        }
        for value in [None, Some(LONG[1..].to_owned())] {
            let variable = |name: &str| {
                if name == SIGNING_SECRET { value.clone() } else { Some(LONG.to_owned()) }
            };
            let error = Settings::read(&path, variable).err().unwrap().to_string();
            assert!(error.contains("make one with `openssl rand -base64 32`"), "{error}");
        }
        let settings = Settings::read(&path, |_| Some(LONG.to_owned()));
        assert_eq!(settings.ok().unwrap().forced_admin, LONG.to_lowercase());
    }
}
