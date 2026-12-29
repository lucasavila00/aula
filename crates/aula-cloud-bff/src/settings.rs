//! The settings of the frontend server: its settings file, and five variables of the environment.

use std::collections::BTreeMap;
use std::num::NonZeroU32;
use std::path::Path;

use aula_cloud_contract::AgentSetup;
use aula_cloud_store::bucket::Place;
use aula_cloud_store::orgs::OrgAddress;
use aula_cloud_store::settings::{self, OfOther, Origin, Secrets, necessary};
use aula_contract::{Dollars, NarrationLanguage};
use serde::de::Error as _;
use serde::{Deserialize, Deserializer};
use url::Url;

use crate::answer::Failure;

const SECRET: &str = "OIDC_CLIENT_SECRET";
const SIGNING_SECRET: &str = "TOKEN_SIGNING_SECRET";

/// The settings that only the git + build server has.
const OF_GIT_BUILD: OfOther = OfOther {
    file: "aula-cloud-git-build.jsonc",
    settings: &[
        "buildsFolder",
        "cache",
        "dataFolder",
        "limits.buildsAtOnce",
        "limits.downloadDays",
        "limits.maxFileMegabytes",
        "limits.maxMemoryGigabytes",
        "limits.maxProjectMediaMegabytes",
        "limits.speechRequestsAtOnce",
        "npmRegistryUrl",
        "repositoriesFolderName",
        "speechServers",
    ],
};

/// The settings file, and the secrets, which are not in it. `example/aula-cloud-bff.jsonc` has each setting.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    /// The web app, the videos, MCP and git.
    pub app_url: Origin,
    /// The language of the projects that the app builds.
    #[serde(deserialize_with = "settings::video_language")]
    pub video_language: NarrationLanguage,
    /// The Postgres database, with no password.
    #[serde(deserialize_with = "settings::database_url")]
    pub database_url: Url,
    /// The bucket of the files that the viewers load.
    pub s3: Place,
    /// The OIDC issuer of the sign-in.
    pub oidc_issuer_url: String,
    /// The client of the app at the issuer.
    pub oidc_client_id: String,
    /// The organization that the server makes at its start.
    pub seed_org: Option<Seed>,
    /// The organization that each person joins when they sign in.
    pub auto_join_org: Option<OrgAddress>,
    /// Whether people can make organizations.
    pub can_create_orgs: bool,
    /// The ways to connect an agent that the web app shows, in this order. The first one is open.
    /// It has one or more, each one time: `read` checks it.
    #[serde(default)]
    pub agent_setups: Vec<AgentSetup>,
    /// The URL of the git + build server.
    pub git_build_url: Url,
    /// The origin of aula's CDN.
    pub cdn_url: Url,
    pub limits: Limits,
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
    pub admin_email: String,
}

/// The limits of what one person does.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    /// The builds that a person starts in one hour: their pushes and retries.
    pub builds_per_person_per_hour: NonZeroU32,
    /// The write tokens of git that the tool `remote` gives in one hour.
    pub git_tokens_per_person_per_hour: NonZeroU32,
    /// The MCP tool calls in one hour.
    pub mcp_tool_calls_per_person_per_hour: NonZeroU32,
    /// The sentences that a person asks of their narration URLs in one hour.
    pub speech_calls_per_person_per_hour: NonZeroU32,
    /// The cost of the speech of the builds and the narration URLs of a person in one hour.
    #[serde(deserialize_with = "some_dollars")]
    pub speech_dollars_per_person_per_hour: Dollars,
    /// The same in 24 hours.
    #[serde(deserialize_with = "some_dollars")]
    pub speech_dollars_per_person_per_day: Dollars,
    /// The same in 7 days.
    #[serde(deserialize_with = "some_dollars")]
    pub speech_dollars_per_person_per_week: Dollars,
}

/// A limit in dollars. It is not 0, as no other limit is.
fn some_dollars<'de, D: Deserializer<'de>>(from: D) -> Result<Dollars, D::Error> {
    let most = Dollars::deserialize(from)?;
    if most == Dollars::ZERO {
        return Err(D::Error::custom("a limit in dollars must be more than 0"));
    }
    Ok(most)
}

impl Settings {
    /// The settings of the file at `path`, and of the variables that `variable` gives.
    pub fn read(path: &Path, variable: impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let mut settings: Self = settings::read(path, &OF_GIT_BUILD)?;
        let setups = &settings.agent_setups;
        let is_twice = |setup| setups.iter().filter(|one| *one == setup).count() > 1;
        if setups.is_empty() || setups.iter().any(is_twice) {
            let why = "agentSetups must be a list with one or more of \"claude\" and \"claudeTeam\", each one time";
            return Err(settings::wrong(path, why).into());
        }
        if let Some(seed) = &mut settings.seed_org {
            seed.admin_email = seed.admin_email.to_lowercase();
        }
        Ok(Self {
            secrets: Secrets::read(&variable)?,
            client_secret: necessary(&variable, SECRET)?,
            token_signing_secret: signing_secret(&variable)?,
            ..settings
        })
    }

    /// The values of the settings that the git + build server has too.
    pub fn shared(&self) -> BTreeMap<String, String> {
        settings::shared(&self.app_url, self.video_language, &self.database_url, &self.s3)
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

    use aula_cloud_git_build::settings as git_build;
    use serde_json::Value;

    use super::*;

    const LONG: &str = "Ana@Example.com, 32 characters!!";

    #[test]
    fn the_five_variables_are_necessary() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("example/aula-cloud-bff.jsonc");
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
            let settings = folder.path().join("aula-cloud-bff.jsonc");
            let address = format!(r#""autoJoinOrg": "{wrong}""#);
            assert!(file.contains(r#""autoJoinOrg": "acme""#));
            fs::write(&settings, file.replace(r#""autoJoinOrg": "acme""#, &address)).unwrap();
            let error = Settings::read(&settings, |_| Some(LONG.to_owned())).err().unwrap();
            let error = error.to_string();
            assert!(error.contains("autoJoinOrg") && error.contains(why), "{error}");
        }

        let settings = folder.path().join("aula-cloud-bff.jsonc");
        let set = r#""speechDollarsPerPersonPerDay": "#;
        assert!(file.contains(&format!("{set}10")));
        fs::write(&settings, file.replace(&format!("{set}10"), &format!("{set}0"))).unwrap();
        let error = Settings::read(&settings, |_| Some(LONG.to_owned())).err().unwrap().to_string();
        assert!(error.contains("a limit in dollars must be more than 0"), "{error}");
    }

    #[test]
    fn agent_setups_has_each_way_one_time() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("example/aula-cloud-bff.jsonc");
        let file = fs::read_to_string(&path).unwrap();
        let folder = tempfile::tempdir().unwrap();
        let settings = folder.path().join("aula-cloud-bff.jsonc");
        let read = |set: &str| {
            let of_example = r#""agentSetups": ["claude"],"#;
            assert!(file.contains(of_example));
            fs::write(&settings, file.replace(of_example, set)).unwrap();
            Settings::read(&settings, |_| Some(LONG.to_owned()))
        };
        let both = read(r#""agentSetups": ["claudeTeam", "claude"],"#).ok().unwrap();
        assert_eq!(both.agent_setups, [AgentSetup::ClaudeTeam, AgentSetup::Claude]);
        let list = r#"agentSetups must be a list with one or more of "claude" and "claudeTeam", each one time"#;
        for (wrong, why) in [
            ("", list),
            (r#""agentSetups": [],"#, list),
            (r#""agentSetups": ["claude", "claude"],"#, list),
            (
                r#""agentSetups": ["codex"],"#,
                "unknown variant `codex`, expected `claude` or `claudeTeam`",
            ),
            (r#""agentSetups": "claude","#, "expected a sequence"),
        ] {
            let error = read(wrong).err().unwrap().to_string();
            assert!(error.contains(settings.to_str().unwrap()), "{error}");
            assert!(error.contains("agentSetups") && error.contains(why), "{wrong}: {error}");
        }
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

    /// The two examples have each setting of the two servers.
    #[test]
    fn a_setting_of_the_other_server_is_refused_with_its_file() {
        let crates = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let bff = crates.join("aula-cloud-bff/example/aula-cloud-bff.jsonc");
        let git_build = crates.join("aula-cloud-git-build/example/aula-cloud-git-build.jsonc");
        let read = |path| {
            let text = fs::read_to_string(path).unwrap();
            aula_contract::settings_file::read::<Value>(&text).unwrap()
        };
        assert_eq!(only_in(&read(&git_build), &read(&bff)), OF_GIT_BUILD.settings);
        assert_eq!(only_in(&read(&bff), &read(&git_build)), git_build::OF_BFF.settings);

        let set = |_: &str| Some(LONG.to_owned());
        let error = Settings::read(&git_build, set).err().unwrap().to_string();
        assert!(
            error.contains(
                "only aula-cloud-git-build.jsonc has these settings: buildsFolder, cache,"
            ),
            "{error}"
        );
        let error = git_build::Settings::read(&bff, set, u64::MAX).err().unwrap().to_string();
        assert!(
            error.contains(
                "only aula-cloud-bff.jsonc has these settings: agentSetups, autoJoinOrg, "
            ),
            "{error}"
        );
        assert!(
            error.ends_with(
                "limits.speechDollarsPerPersonPerWeek, oidcClientId, oidcIssuerUrl, seedOrg"
            ),
            "{error}"
        );
    }
}
