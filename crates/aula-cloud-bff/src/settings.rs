//! The settings of the frontend server: the settings file of the install, and the variables of the environment that have
//! its secrets.

use std::path::Path;
use std::sync::Arc;

use aula_cloud_contract::is_reserved;
use aula_cloud_store::settings::{
    Access, File, Limits, Origin, Space, SpaceManager, necessary, wrong,
};
use aula_cloud_store::spaces::SpaceAddress;
use aula_contract::NarrationLanguage;
use url::Url;

use crate::answer::Failure;
use crate::sign_in::Provider;

const SIGNING_SECRET: &str = "TOKEN_SIGNING_SECRET";

/// What the server reads of the install.
pub struct Settings {
    /// The web app, the videos, MCP and git.
    pub app_url: Origin,
    /// The spaces: one or more.
    pub spaces: Vec<SpaceSettings>,
    /// The secret of the install: the keys of all that the server seals or signs come from it.
    pub token_signing_secret: String,
    /// The language of the projects that the app builds.
    pub video_language: NarrationLanguage,
    /// The database and the bucket.
    pub access: Access,
    /// The URL of the git + build server.
    pub git_build_url: Url,
    pub limits: Limits,
    /// The origin of aula's CDN.
    pub cdn_url: Url,
}

/// A space of the settings file.
pub struct SpaceSettings {
    pub address: SpaceAddress,
    /// What people read.
    pub name: String,
    pub provider: Arc<Provider>,
    /// The email of the person who is always an admin of the space, in lower case.
    pub forced_admin: String,
}

impl Settings {
    /// The settings of the file at `path`, and of the variables that `variable` gives.
    pub fn read(path: &Path, variable: impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let file = File::read(path)?;
        let hosted = || Url::parse(aula_cdn::HOSTED_ORIGIN).expect("a constant is a URL");
        Ok(Self {
            app_url: file.app_url,
            spaces: spaces(path, file.space_manager, &variable)?,
            token_signing_secret: signing_secret(&variable)?,
            video_language: file.video_language,
            access: Access::of(path, file.database_url, file.s3, &variable)?,
            git_build_url: file.git_build_url,
            limits: file.limits,
            cdn_url: file.cdn_url.unwrap_or_else(hosted),
        })
    }
}

/// The spaces of the settings file at `path`.
fn spaces(
    path: &Path,
    SpaceManager::Static { spaces }: SpaceManager,
    variable: &impl Fn(&str) -> Option<String>,
) -> Result<Vec<SpaceSettings>, Failure> {
    let mut read: Vec<SpaceSettings> = Vec::new();
    for Space { address, name, forced_admin_email, sso } in spaces {
        let refused = |why: &str| {
            Err(wrong(path, format!("the address of the space \"{address}\" {why}")).into())
        };
        let Some(parsed) = SpaceAddress::parse(&address) else {
            return refused(
                "must have 1 to 63 lowercase letters, digits, - and _, and start with a letter or a digit",
            );
        };
        if is_reserved(&address) {
            return refused("is the start of a path of the app: use another one");
        }
        if read.iter().any(|space| space.address == parsed) {
            return refused("comes two times");
        }
        read.push(SpaceSettings {
            address: parsed,
            name,
            provider: Arc::new(Provider {
                issuer: sso.issuer_url,
                client: sso.client_id,
                secret: necessary(variable, &sso.client_secret_variable)?,
            }),
            forced_admin: forced_admin_email.to_lowercase(),
        });
    }
    if read.is_empty() {
        return Err(wrong(path, "spaceManager needs one space or more").into());
    }
    Ok(read)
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
    use std::fs;

    use super::*;

    const LONG: &str = "Ana@Example.com, 32 characters!!";

    fn example() -> std::path::PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../aula-cloud-store/example/aula-cloud.jsonc")
    }

    #[test]
    fn the_variables_of_the_secrets_are_necessary() {
        let names = [
            "ACME_OIDC_CLIENT_SECRET",
            "DATABASE_PASSWORD",
            "AWS_ACCESS_KEY_ID",
            "AWS_SECRET_ACCESS_KEY",
        ];
        for missing in names {
            for value in [None, Some(String::new())] {
                let variable = |name: &str| {
                    if name == missing { value.clone() } else { Some(LONG.to_owned()) }
                };
                let error = Settings::read(&example(), variable).err().unwrap().to_string();
                assert_eq!(error, format!("the environment variable {missing} is not set"));
            }
        }
        for value in [None, Some(LONG[1..].to_owned())] {
            let variable = |name: &str| {
                if name == SIGNING_SECRET { value.clone() } else { Some(LONG.to_owned()) }
            };
            let error = Settings::read(&example(), variable).err().unwrap().to_string();
            assert!(error.contains("make one with `openssl rand -base64 32`"), "{error}");
        }
    }

    #[test]
    fn an_address_that_no_space_can_have_stops_the_start() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("aula-cloud.jsonc");
        let read = |address: &str, email: &str| {
            let text = fs::read_to_string(example()).unwrap();
            let text = text.replace("\"acme\"", &format!("{address:?}"));
            fs::write(&path, text.replace("ana@example.com", email)).unwrap();
            Settings::read(&path, |_| Some(LONG.to_owned()))
        };
        for reserved in ["app", "aula-cdn", "aula-npm", "callback", "health"] {
            let error = read(reserved, "ana@example.com").err().unwrap().to_string();
            assert!(error.contains("is the start of a path of the app"), "{error}");
        }
        for wrong in ["", "Acme", "-", ".well-known", "a/b"] {
            let error = read(wrong, "ana@example.com").err().unwrap().to_string();
            assert!(error.contains("must have 1 to 63 lowercase letters"), "{error}");
        }
        let settings = read("acme-2", "Ana@Example.com").ok().unwrap();
        assert_eq!(settings.spaces[0].forced_admin, "ana@example.com");
    }
}
