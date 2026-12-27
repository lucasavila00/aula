//! The settings of the git + build server: the settings file of the install, and three variables of the environment.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use aula_cloud_store::Failure;
use aula_cloud_store::settings::{Access, File, Limits, Origin, wrong};
use aula_contract::NarrationLanguage;
use aula_results::CacheLimits;
use url::Url;

/// What the server reads of the install.
pub struct Settings {
    /// The origin of the app: a push shows the page of its draft, and a build gets the CDN files from it.
    pub app_url: Origin,
    /// The language of the projects that the app builds.
    pub video_language: NarrationLanguage,
    /// The volume of the git repositories.
    pub data_folder: PathBuf,
    /// The database and the bucket.
    pub access: Access,
    /// The path of the folder of the git repositories, in `data_folder`.
    pub repositories: PathBuf,
    /// The volume of what only the builds use, and can make again: the speech and the aula programs.
    pub builds_folder: PathBuf,
    /// The limits of the folders of the asset cache in `builds_folder`.
    pub cache: CacheLimits,
    /// The URL of the speech server: it speaks each voice that is not of aula (`docs/contracts/speech-server.md`).
    pub speech_server_url: Option<Url>,
    /// The limits of the install.
    pub limits: Limits,
    /// npm's registry. It ends with `/`.
    pub npm_registry_url: Url,
}

impl Settings {
    /// The settings of the file at `path`, and of the variables that `variable` gives.
    ///
    /// # Errors
    ///
    /// A setting is wrong or missing. The error says which one.
    pub fn read(path: &Path, variable: impl Fn(&str) -> Option<String>) -> Result<Self, Failure> {
        let file = File::read(path)?;
        let name = &file.repositories_folder_name;
        if Path::new(name).file_name() != Some(OsStr::new(name)) {
            let reason = format!(
                "repositoriesFolderName is \"{name}\", but it must be one name in dataFolder, with no / and not \"..\""
            );
            return Err(wrong(path, reason));
        }
        file.cache.check().map_err(|reason| wrong(path, reason))?;
        let registry = &file.npm_registry_url;
        if !registry.path().ends_with('/') {
            return Err(wrong(
                path,
                format!("npmRegistryUrl is {registry}, but it must end with /"),
            ));
        }
        Ok(Self {
            app_url: file.app_url,
            video_language: file.video_language,
            repositories: file.data_folder.join(name),
            data_folder: file.data_folder,
            access: Access::of(path, file.database_url, file.s3, &variable)?,
            builds_folder: file.builds_folder,
            cache: file.cache,
            speech_server_url: file.speech_server_url,
            limits: file.limits,
            npm_registry_url: file.npm_registry_url,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn a_wrong_place_of_the_data_is_refused() {
        let example = include_str!("../../aula-cloud-store/example/aula-cloud.jsonc");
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
            assert!(error.contains("databaseUrl must be a URL such as"), "{error}");
        }
    }

    #[test]
    fn a_setting_that_is_missing_or_wrong_is_refused() {
        let example = include_str!("../../aula-cloud-store/example/aula-cloud.jsonc");
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("aula-cloud.jsonc");
        let speech = "\"speech\": { \"maxGigabytes\": 10, \"unusedDays\": 90 },";
        assert!(example.contains(speech));
        for (from, to, says) in [
            ("\"cache\"", "\"cached\"", "unknown field `cached`"),
            (speech, "", "missing field `speech`"),
            (speech, "\"speech\": { \"maxGigabytes\": 10 },", "missing field `unusedDays`"),
            (speech, "\"speech\": { \"unusedDays\": 90 },", "missing field `maxGigabytes`"),
            ("\"measured\"", "\"other\"", "unknown field `other`"),
            ("\"cdnUrl\"", "// \"cdnUrl\"", "missing field `cdnUrl`"),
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
            ("10,", "0,", "cache.speech.maxGigabytes is 0, but it must be larger than 0"),
            ("10,", "-1,", "cache.speech.maxGigabytes is -1, but it must be larger than 0"),
            ("90 }", "2 }", "cache.speech.unusedDays is 2, but it must be 3 or more"),
            ("\"exportDays\"", "// \"exportDays\"", "limits: missing field `exportDays`"),
            (
                "AtOnce\": 16",
                "AtOnce\": 0",
                "limits.speechRequestsAtOnce: invalid value: integer `0`",
            ),
        ] {
            assert!(example.contains(from));
            fs::write(&path, example.replace(from, to)).unwrap();
            let error = Settings::read(&path, |_| Some("set".to_owned())).err().unwrap();
            assert!(error.to_string().contains(says), "{error}");
        }
    }
}
