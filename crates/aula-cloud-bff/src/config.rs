//! The config of the frontend server: its config file, and five variables of the environment.

use std::path::Path;

use aula_cloud_store::bucket::Place;
use aula_cloud_store::config::{self, Elsewhere, ON_THE_PAGE, Origin, Secrets, necessary};
use aula_cloud_store::orgs::OrgAddress;
use aula_cloud_store::shared_config::SharedConfig;
use aula_contract::NarrationLanguage;
use serde::de::Error as _;
use serde::{Deserialize, Deserializer};
use url::Url;

use crate::answer::Failure;

const SECRET: &str = "OIDC_CLIENT_SECRET";
const SIGNING_SECRET: &str = "TOKEN_SIGNING_SECRET";

/// What only the config file of the git + build server has.
const OF_GIT_BUILD: Elsewhere = Elsewhere {
    place: "aula-cloud-git-build.jsonc",
    names: &[
        "buildsFolder",
        "cache",
        "dataFolder",
        "limits.buildsAtOnce",
        "limits.downloadDays",
        "limits.maxMemoryGigabytes",
        "limits.speechRequestsAtOnce",
        "npmRegistryUrl",
        "repositoriesFolderName",
        "speechServers",
    ],
};

/// The config file, and the secrets, which are not in it. `example/aula-cloud-bff.jsonc` has each value.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    /// The web app, the videos, MCP and git.
    pub app_url: Origin,
    /// The language of the projects that the app builds.
    #[serde(deserialize_with = "config::video_language")]
    pub video_language: NarrationLanguage,
    /// The Postgres database, with no password.
    #[serde(deserialize_with = "config::database_url")]
    pub database_url: Url,
    /// The bucket of the files that the viewers load.
    pub s3: Place,
    /// The OIDC issuer of the sign-in.
    pub oidc_issuer_url: String,
    /// The client of the app at the issuer.
    pub oidc_client_id: String,
    /// The emails of the admins of the installation, in lower case: one or more.
    #[serde(deserialize_with = "one_or_more")]
    pub installation_admins: Vec<String>,
    /// The organization that the server makes at its start.
    pub seed_org: Seed,
    /// The URL of the git + build server.
    pub git_build_url: Url,
    /// The origin of aula's CDN.
    pub cdn_url: Url,
    /// The secrets of the database and the bucket.
    #[serde(skip)]
    pub secrets: Secrets,
    /// The secret of the client at the issuer. Only the requests to the issuer use it.
    #[serde(skip)]
    pub client_secret: String,
    /// The secret of the install: the keys of all that the server seals or signs come from it.
    #[serde(skip)]
    pub token_signing_secret: String,
}

/// An organization that the server makes at its start.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Seed {
    /// Another address makes another organization.
    pub address: OrgAddress,
    /// What people read. The server writes it at each start.
    pub name: String,
    /// The email of the person who is always an admin of it, in lower case.
    pub org_admin_email: String,
}

impl Config {
    /// The config of the file at `path`, and of the variables that `variable` gives.
    pub fn read(path: &Path, variable: impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let mut config: Self = config::read(path, &[OF_GIT_BUILD, ON_THE_PAGE])?;
        let org_admin = &mut config.seed_org.org_admin_email;
        for email in config.installation_admins.iter_mut().chain([org_admin]) {
            *email = email.to_lowercase();
        }
        Ok(Self {
            secrets: Secrets::read(&variable)?,
            client_secret: necessary(&variable, SECRET)?,
            token_signing_secret: signing_secret(&variable)?,
            ..config
        })
    }

    /// The config that the git + build server needs too.
    pub fn shared(&self) -> SharedConfig {
        SharedConfig {
            app_url: self.app_url.clone(),
            video_language: self.video_language,
            s3: self.s3.clone(),
        }
    }
}

/// The emails of `installationAdmins`. With none, nobody can change the settings.
fn one_or_more<'de, D: Deserializer<'de>>(file: D) -> Result<Vec<String>, D::Error> {
    let emails = Vec::deserialize(file)?;
    if emails.is_empty() {
        return Err(D::Error::custom("installationAdmins is empty: write one email or more"));
    }
    Ok(emails)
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

    use aula_cloud_git_build::config as git_build;
    use serde_json::Value;

    use super::*;

    const LONG: &str = "Ana@Example.com, 32 characters!!";

    #[test]
    fn the_variables_and_the_first_admins_are_necessary() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("example/aula-cloud-bff.jsonc");
        let names = [SECRET, "DATABASE_PASSWORD", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"];
        for missing in names {
            for value in [None, Some(String::new())] {
                let variable = |name: &str| {
                    if name == missing { value.clone() } else { Some(LONG.to_owned()) }
                };
                let error = Config::read(&path, variable).err().unwrap().to_string();
                assert_eq!(error, format!("the environment variable {missing} is not set"));
            }
        }
        for value in [None, Some(LONG[1..].to_owned())] {
            let variable = |name: &str| {
                if name == SIGNING_SECRET { value.clone() } else { Some(LONG.to_owned()) }
            };
            let error = Config::read(&path, variable).err().unwrap().to_string();
            assert!(error.contains("make one with `openssl rand -base64 32`"), "{error}");
        }
        // An email is in lower case, as that of a person.
        let file = fs::read_to_string(&path).unwrap();
        let folder = tempfile::tempdir().unwrap();
        let config = folder.path().join("aula-cloud-bff.jsonc");
        let set = |from: &str, to: &str| {
            assert!(file.contains(from));
            fs::write(&config, file.replace(from, to)).unwrap();
            Config::read(&config, |_| Some(LONG.to_owned()))
        };
        let seed = set("ana@example.com", "Ana@Example.com").ok().unwrap().seed_org;
        assert_eq!(seed.org_admin_email, "ana@example.com");
        let admins = r#"["maria@example.com"]"#;
        let read = set(admins, r#"["Maria@Example.com", "ANA@example.com"]"#).ok().unwrap();
        assert_eq!(read.installation_admins, ["maria@example.com", "ana@example.com"]);

        // The two are required. An address cannot be the first part of a path of the app.
        for (from, to, why) in [
            (r#""orgAdminEmail":"#, r#""adminEmail":"#, "unknown field `adminEmail`"),
            (r#""orgAdminEmail": "ana@example.com","#, "", "missing field `orgAdminEmail`"),
            (
                r#""installationAdmins": ["maria@example.com"],"#,
                "",
                "missing field `installationAdmins`",
            ),
            (admins, "[]", "installationAdmins is empty: write one email or more"),
            (r#""address": "acme""#, r#""address": "mcp""#, "uses the address mcp itself"),
            (r#""address": "acme""#, r#""address": "A b""#, "address"),
        ] {
            let error = set(from, to).err().unwrap().to_string();
            assert!(error.contains(config.to_str().unwrap()), "{error}");
            assert!(error.contains(why), "{to}: {error}");
        }
        let mut all: Value = aula_contract::settings_file::read(&file).unwrap();
        all.as_object_mut().unwrap().remove("seedOrg");
        fs::write(&config, all.to_string()).unwrap();
        let error = Config::read(&config, |_| Some(LONG.to_owned())).err().unwrap().to_string();
        assert!(error.contains("missing field `seedOrg`"), "{error}");
    }

    /// The names of the settings of `all` that `other` does not have.
    fn only_in(all: &Value, other: &Value) -> Vec<String> {
        let mut names = Vec::new();
        for (name, value) in all.as_object().unwrap() {
            match other.get(name) {
                None => names.push(name.clone()),
                Some(other) if value.is_object() => {
                    names.extend(
                        only_in(value, other).iter().map(|inner| format!("{name}.{inner}")),
                    );
                }
                Some(_) => {}
            }
        }
        names
    }

    #[test]
    fn a_value_at_another_place_is_refused_with_that_place() {
        let crates = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let bff = crates.join("aula-cloud-bff/example/aula-cloud-bff.jsonc");
        let git_build = crates.join("aula-cloud-git-build/example/aula-cloud-git-build.jsonc");
        let read = |path| {
            let text = fs::read_to_string(path).unwrap();
            aula_contract::settings_file::read::<Value>(&text).unwrap()
        };
        // `names` has each limit.
        let mut of_bff = read(&bff);
        of_bff["limits"] = serde_json::json!({});
        assert_eq!(only_in(&read(&git_build), &of_bff), OF_GIT_BUILD.names);
        assert_eq!(only_in(&read(&bff), &read(&git_build)), git_build::OF_BFF.names);

        fn set(_: &str) -> Option<String> {
            Some(LONG.to_owned())
        }
        let error = Config::read(&git_build, set).err().unwrap().to_string();
        assert!(
            error.contains("only aula-cloud-git-build.jsonc has buildsFolder, cache,"),
            "{error}"
        );
        let error = git_build::Config::read(&bff, set, u64::MAX).err().unwrap().to_string();
        assert!(error.contains("only aula-cloud-bff.jsonc has appUrl, cdnUrl,"), "{error}");

        // The settings that an admin changes in the web app are in neither file.
        let folder = tempfile::tempdir().unwrap();
        let refusals: [(_, fn(&Path) -> Option<String>); 2] = [
            (&bff, |path: &Path| Config::read(path, set).err().map(|error| error.to_string())),
            (&git_build, |path: &Path| {
                git_build::Config::read(path, set, u64::MAX).err().map(|error| error.to_string())
            }),
        ];
        for (example, refusal) in refusals {
            let mut file = read(example);
            file["canCreateOrgs"] = false.into();
            file["limits"]["speechDollarsPerPersonPerDay"] = 10.into();
            let path = folder.path().join(example.file_name().unwrap());
            fs::write(&path, file.to_string()).unwrap();
            let error = refusal(&path).unwrap();
            let why = "only the page Settings of the admin panel has canCreateOrgs, limits.speechDollarsPerPersonPerDay";
            assert!(error.contains(why), "{error}");
        }
    }
}
