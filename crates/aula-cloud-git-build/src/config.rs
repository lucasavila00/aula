//! The config of the git + build server: its config file, and three variables of the environment.

use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::num::{NonZeroU16, NonZeroU32};
use std::path::{Path, PathBuf};

use aula_cloud_store::Failure;
use aula_cloud_store::config::{self, OfOther, Secrets, wrong};
use aula_contract::MaxMemoryGigabytes;
use aula_diagnostic::{Memory, memory};
use serde::Deserialize;
use url::Url;

use crate::cleaning::CloudLimits;

/// What only the config file of the frontend server has.
pub const OF_BFF: OfOther = OfOther {
    file: "aula-cloud-bff.jsonc",
    names: &[
        "appUrl",
        "cdnUrl",
        "gitBuildUrl",
        "installAdmins",
        "oidcClientId",
        "oidcIssuerUrl",
        "s3",
    ],
};

/// The config file, and the secrets, which are not in it. `example/aula-cloud-git-build.jsonc` has each value.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    /// The Postgres database, with no password.
    #[serde(deserialize_with = "config::database_url")]
    pub database_url: Url,
    /// The volume of the git repositories.
    pub data_folder: PathBuf,
    /// The name of the folder of the git repositories, in `data_folder`.
    pub repositories_folder_name: String,
    /// The volume of what only the builds use, and can make again: the speech and the aula programs.
    pub builds_folder: PathBuf,
    /// The limits of the folders of the asset cache in `builds_folder`.
    pub cache: CloudLimits,
    /// npm's registry. It ends with `/`.
    pub npm_registry_url: Url,
    /// The URL of each speech server, by its name: they speak the voices that are not of aula
    /// (`docs/contracts/speech-server.md`). With none, the install has only the voices of aula.
    #[serde(default)]
    pub speech_servers: BTreeMap<String, Url>,
    /// The limits of the install.
    pub limits: Limits,
    /// The secrets of the database and the bucket.
    #[serde(skip)]
    pub secrets: Secrets,
}

/// The limits of an install.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    /// The builds that run at the same time. The next one waits.
    pub builds_at_once: NonZeroU32,
    /// The most memory of one build, and of one export of an MP4 file.
    pub max_memory_gigabytes: MaxMemoryGigabytes,
    /// The sentences that the whole install asks of all the speech servers together at the same time. The next one waits.
    pub speech_requests_at_once: NonZeroU32,
    /// The days that people can download an MP4 file.
    pub download_days: NonZeroU16,
}

impl Config {
    /// The config of the file at `path`, and of the variables that `variable` gives. `memory` is that of the server or of its
    /// container, in bytes.
    ///
    /// # Errors
    ///
    /// A value is wrong or missing, or the builds need more than `memory`. The error says which one.
    pub fn read(
        path: &Path,
        variable: impl Fn(&str) -> Option<String>,
        memory: u64,
    ) -> Result<Self, Failure> {
        let config: Self = config::read(path, &OF_BFF)?;
        let name = &config.repositories_folder_name;
        if Path::new(name).file_name() != Some(OsStr::new(name)) {
            let reason = format!(
                "repositoriesFolderName is \"{name}\", but it must be one name in dataFolder, with no / and not \"..\""
            );
            return Err(wrong(path, reason));
        }
        config.cache.check().map_err(|reason| wrong(path, reason))?;
        builds_fit(&config.limits, memory).map_err(|reason| wrong(path, reason))?;
        let registry = &config.npm_registry_url;
        if !registry.path().ends_with('/') {
            let reason = format!("npmRegistryUrl is {registry}, but it must end with /");
            return Err(wrong(path, reason));
        }
        Ok(Self { secrets: Secrets::read(&variable)?, ..config })
    }

    /// The folder of the git repositories.
    pub fn repositories(&self) -> PathBuf {
        self.data_folder.join(&self.repositories_folder_name)
    }
}

/// An error when all the builds and exports that run at the same time can use more than the `server` bytes of the server together.
fn builds_fit(limits: &Limits, server: u64) -> Result<(), String> {
    let builds = limits.builds_at_once.get();
    let all = u64::from(builds) * limits.max_memory_gigabytes.bytes();
    if all <= server {
        return Ok(());
    }
    let one = memory(limits.max_memory_gigabytes.bytes(), Memory::Has);
    let (all, has) = (memory(all, Memory::Needs), memory(server, Memory::Has));
    Err(format!(
        "limits.buildsAtOnce is {builds} and limits.maxMemoryGigabytes is {one}, so the builds and the exports can use {all} \
         together, but the server or its container has {has}. Set a smaller limits.buildsAtOnce or \
         limits.maxMemoryGigabytes, or give the server more memory. Leave about 4 GB for Postgres, the bucket and the two servers"
    ))
}

/// The example of the config file.
#[cfg(any(test, feature = "test-support"))]
pub const EXAMPLE: &str = include_str!("../example/aula-cloud-git-build.jsonc");

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    /// The memory of a server that is sold with 8 GB: 7.7 GB.
    const SERVER: u64 = (77_u64 << 30).div_ceil(10);

    #[test]
    fn a_wrong_place_of_the_data_is_refused() {
        let example = EXAMPLE;
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("aula-cloud-git-build.jsonc");
        let refused = |text: &str| {
            fs::write(&path, text).unwrap();
            let set = |_: &str| Some("set".to_owned());
            Config::read(&path, set, SERVER).err().map(|error| error.to_string())
        };
        assert_eq!(refused(example), None);
        for other in ["", ".", "..", "../data", "a/b", "a/", "/data"] {
            let line = |name| format!("\"repositoriesFolderName\": \"{name}\"");
            assert!(example.contains(&line("repositories-054")));
            let error = refused(&example.replace(&line("repositories-054"), &line(other))).unwrap();
            let says = format!("repositoriesFolderName is \"{other}\", but it must be one name");
            assert!(error.contains(&says), "{error}");
        }
        for other in [
            "postgres://aula:secret@postgres/aula-cloud",
            "postgres://aula@postgres/aula-cloud?password=secret",
            "file:///data/aula-cloud",
        ] {
            let error = refused(&example.replace("postgres://aula@postgres/aula-cloud-054", other));
            let error = error.unwrap();
            assert!(error.contains("databaseUrl: it must be a URL such as"), "{error}");
        }
    }

    #[test]
    fn a_setting_that_is_missing_or_wrong_is_refused() {
        let example = EXAMPLE;
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("aula-cloud-git-build.jsonc");
        let speech = "\"speech\": { \"maxGigabytes\": 10, \"unusedDays\": 90 },";
        assert!(example.contains(speech));
        let packages = "\"packages\": { \"maxGigabytes\": 1,";
        for (from, to, says) in [
            ("\"cache\"", "\"cached\"", "unknown field `cached`"),
            (speech, "", "missing field `speech`"),
            (speech, "\"speech\": { \"maxGigabytes\": 10 },", "missing field `unusedDays`"),
            (speech, "\"speech\": { \"unusedDays\": 90 },", "missing field `maxGigabytes`"),
            ("\"measured\"", "\"other\"", "unknown field `other`"),
            ("\"packages\"", "// \"packages\"", "cache: missing field `packages`"),
            (
                packages,
                "\"packages\": { \"maxGigabytes\": 0,",
                "cache.packages.maxGigabytes is 0, but",
            ),
            ("\"npmRegistryUrl\"", "// \"npmRegistryUrl\"", "missing field `npmRegistryUrl`"),
            (
                "npmjs.org/",
                "npmjs.org/npm",
                "npmRegistryUrl is https://registry.npmjs.org/npm, but",
            ),
            (
                "\"maxMemoryGigabytes\"",
                "// \"maxMemoryGigabytes\"",
                "missing field `maxMemoryGigabytes`",
            ),
            (
                "Gigabytes\": 2,",
                "Gigabytes\": 0.5,",
                "limits.maxMemoryGigabytes: it is 0.5, but it must be 1 or more",
            ),
            (
                "Gigabytes\": 2,",
                "Gigabytes\": null,",
                "limits.maxMemoryGigabytes: null is not a value",
            ),
            ("10,", "0,", "cache.speech.maxGigabytes is 0, but it must be larger than 0"),
            ("10,", "-1,", "cache.speech.maxGigabytes is -1, but it must be larger than 0"),
            ("90 }", "2 }", "cache.speech.unusedDays is 2, but it must be 3 or more"),
            (
                "http://kokoro-native-en:8080",
                "kokoro",
                "speechServers.kokoro: relative URL without a base",
            ),
            ("\"downloadDays\"", "// \"downloadDays\"", "limits: missing field `downloadDays`"),
            (
                "AtOnce\": 16",
                "AtOnce\": 0",
                "limits.speechRequestsAtOnce: invalid value: integer `0`",
            ),
        ] {
            assert!(example.contains(from));
            fs::write(&path, example.replace(from, to)).unwrap();
            let error = Config::read(&path, |_| Some("set".to_owned()), SERVER).err().unwrap();
            assert!(error.to_string().contains(says), "{error}");
        }
    }
    /// The examples have two builds of 2 GB, and `SERVER` runs them.
    #[test]
    fn builds_that_need_more_memory_than_the_server_has_are_refused() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("aula-cloud-git-build.jsonc");
        let one_vm = include_str!("../../../deploy/one-vm/aula-cloud-git-build.jsonc");
        for example in [EXAMPLE, one_vm] {
            let read = |builds: &str| {
                let text = example.replace("\"buildsAtOnce\": 2", builds);
                fs::write(&path, text).unwrap();
                Config::read(&path, |_| Some("set".to_owned()), SERVER).map(|_| ())
            };
            read("\"buildsAtOnce\": 2").unwrap();
            let error = read("\"buildsAtOnce\": 4").unwrap_err().to_string();
            let says = "limits.buildsAtOnce is 4 and limits.maxMemoryGigabytes is 2.0 GB, so the builds and the exports can use 8.0 GB \
                        together, but the server or its container has 7.7 GB. Set a smaller";
            assert!(error.contains(says), "{error}");
        }
    }
}
