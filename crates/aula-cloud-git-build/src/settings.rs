//! The settings of the git + build server: its settings file, and three variables of the environment.

use std::ffi::OsStr;
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
use std::time::Duration;

use aula_cloud_store::Failure;
use aula_cloud_store::bucket::Place;
use aula_cloud_store::settings::{Access, Origin, check_language, read, wrong};
use aula_contract::NarrationLanguage;
use serde::Deserialize;
use url::Url;

/// The most time that a narration has for the sentences that it started, when its build stops. Kubernetes gives 30 seconds
/// for the whole stop.
const NARRATED: Duration = Duration::from_secs(20);

/// The settings file. The example of the image has each field.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct File {
    app_url: Url,
    video_language: NarrationLanguage,
    data_folder: PathBuf,
    database_url: Url,
    repositories_folder_name: String,
    builds_folder: PathBuf,
    s3: Place,
    speech_server_url: Url,
    limits: Limits,
    /// Only the tests give one.
    #[serde(default = "npm_registry")]
    npm_registry_url: Url,
}

/// The limits of the builds.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    /// The builds that one person starts in one hour.
    pub builds_per_person_per_hour: NonZeroU32,
    /// The builds that run at the same time. The next one waits.
    pub builds_at_once: NonZeroU32,
}

/// npm's registry.
fn npm_registry() -> Url {
    let npm = aula_cloud_build::REGISTRY;
    Url::parse(npm).unwrap_or_else(|error| panic!("{npm}: {error}"))
}

/// What the server reads of the install.
pub struct Settings {
    /// The origin of the app: a push shows the page of its draft, and a build gets the CDN files from it.
    pub app_url: Origin,
    /// The language of the repositories that the app builds.
    pub video_language: NarrationLanguage,
    /// The volume of the git repositories.
    pub data_folder: PathBuf,
    /// The database and the bucket.
    pub access: Access,
    /// The path of the folder of the git repositories, in `data_folder`.
    pub repositories: PathBuf,
    /// The volume of what only the builds use, and can make again: the speech and the aula programs.
    pub builds_folder: PathBuf,
    /// The URL of the speech server: it speaks each voice that is not of aula (`docs/contracts/voices.md`).
    pub speech_server_url: Url,
    /// The limits of the builds.
    pub limits: Limits,
    /// npm's registry. It ends with `/`.
    pub npm_registry_url: Url,
    /// The most time that a narration has for the sentences that it started, when its build stops. The file does not
    /// have it: only the tests give another one.
    pub narrated: Duration,
}

impl Settings {
    /// The settings of the file at `path`, and of the variables that `variable` gives.
    ///
    /// # Errors
    ///
    /// A setting is wrong or missing. The error says which one.
    pub fn read(path: &Path, variable: impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let file: File = read(path)?;
        let app_url = Origin::of(&file.app_url)?;
        check_language(path, file.video_language)?;
        let name = &file.repositories_folder_name;
        if Path::new(name).file_name() != Some(OsStr::new(name)) {
            let reason = format!(
                "repositoriesFolderName is \"{name}\", but it must be one name in dataFolder, with no / and not \"..\""
            );
            return Err(wrong(path, reason));
        }
        Ok(Self {
            app_url,
            video_language: file.video_language,
            repositories: file.data_folder.join(name),
            data_folder: file.data_folder,
            access: Access::of(path, file.database_url, file.s3, &variable)?,
            builds_folder: file.builds_folder,
            speech_server_url: file.speech_server_url,
            limits: file.limits,
            npm_registry_url: file.npm_registry_url,
            narrated: NARRATED,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn a_wrong_place_of_the_data_is_refused() {
        let example = include_str!("../example/aula-cloud-git-build.jsonc");
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("aula-cloud-git-build.jsonc");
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
            assert!(error.contains("databaseUrl must be a URL such as"), "{error}");
        }
    }
}
