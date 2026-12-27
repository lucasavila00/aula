//! The settings of the frontend server: the settings file of the install, and five variables of the environment.

use std::path::Path;

use aula_cloud_store::orgs::OrgAddress;
use aula_cloud_store::settings::{Access, File, Limits, Origin, SeedOrg, necessary, wrong};
use aula_contract::NarrationLanguage;
use url::Url;

use crate::answer::Failure;

const SECRET: &str = "OIDC_CLIENT_SECRET";
const SIGNING_SECRET: &str = "TOKEN_SIGNING_SECRET";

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
    /// The organization that the server makes at its start.
    pub seed_org: Option<Seed>,
    /// The organization that each person joins when they sign in.
    pub auto_join_org: Option<OrgAddress>,
    /// Whether people can make organizations.
    pub can_create_orgs: bool,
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

/// `seedOrg` of the settings file.
pub struct Seed {
    pub address: OrgAddress,
    /// What people read.
    pub name: String,
    /// The email of the person who is always an admin of it, in lower case.
    pub admin_email: String,
}

impl Settings {
    /// The settings of the file at `path`, and of the variables that `variable` gives.
    pub fn read(path: &Path, variable: impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let file = File::read(path)?;
        let address = |setting: &str, text: &str| {
            OrgAddress::parse(text).map_err(|why| wrong(path, format!("{setting}: {why}")))
        };
        let seed = |SeedOrg { address: text, name, admin_email }: SeedOrg| {
            let address = address("seedOrg.address", &text)?;
            Ok::<_, Failure>(Seed { address, name, admin_email: admin_email.to_lowercase() })
        };
        Ok(Self {
            app_url: file.app_url,
            oidc_issuer_url: file.oidc_issuer_url,
            oidc_client_id: file.oidc_client_id,
            client_secret: necessary(&variable, SECRET)?,
            token_signing_secret: signing_secret(&variable)?,
            seed_org: file.seed_org.map(seed).transpose()?,
            auto_join_org: file
                .auto_join_org
                .map(|text| address("autoJoinOrg", &text))
                .transpose()?,
            can_create_orgs: file.can_create_orgs,
            video_language: file.video_language,
            access: Access::of(path, file.database_url, file.s3, &variable)?,
            git_build_url: file.git_build_url,
            limits: file.limits,
            cdn_url: file.cdn_url,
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
    use std::fs;

    use super::*;

    const LONG: &str = "Ana@Example.com, 32 characters!!";

    #[test]
    fn the_five_variables_are_necessary() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../aula-cloud-store/example/aula-cloud.jsonc");
        let names = [SECRET, "DATABASE_PASSWORD", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"];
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
        assert_eq!(settings.ok().unwrap().seed_org.unwrap().admin_email, "ana@example.com");

        // An address cannot be the first part of a path of the app.
        let folder = tempfile::tempdir().unwrap();
        let file = fs::read_to_string(&path).unwrap();
        for (wrong, why) in [("mcp", "uses the address mcp itself"), ("A b", "address")] {
            let settings = folder.path().join("aula-cloud.jsonc");
            let address = format!(r#""autoJoinOrg": "{wrong}""#);
            assert!(file.contains(r#""autoJoinOrg": "acme""#));
            fs::write(&settings, file.replace(r#""autoJoinOrg": "acme""#, &address)).unwrap();
            let error = Settings::read(&settings, |_| Some(LONG.to_owned())).err().unwrap();
            let error = error.to_string();
            assert!(error.contains("autoJoinOrg") && error.contains(why), "{error}");
        }
    }
}
