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
    /// The settings of the file at `path`, and of the variables that `variable` gives. `memory` is that of the server or of its
    /// container, in bytes.
    ///
    /// # Errors
    ///
    /// A setting is wrong or missing, or the builds need more than `memory`. The error says which setting.
    pub fn read(
        path: &Path,
        variable: impl Fn(&str) -> Option<String>,
        memory: u64,
    ) -> Result<Self, Failure> {
        let file = File::read(path)?;
        let name = &file.repositories_folder_name;
        if Path::new(name).file_name() != Some(OsStr::new(name)) {
            let reason = format!(
                "repositoriesFolderName is \"{name}\", but it must be one name in dataFolder, with no / and not \"..\""
            );
            return Err(wrong(path, reason));
        }
        file.cache.check().map_err(|reason| wrong(path, reason))?;
        builds_fit(&file.limits, memory).map_err(|reason| wrong(path, reason))?;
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

/// An error when all the builds and exports that run at the same time can use more than `memory` bytes together.
fn builds_fit(limits: &Limits, memory: u64) -> Result<(), String> {
    let builds = limits.builds_at_once.get();
    let all = u64::from(builds) * limits.max_memory_gigabytes.bytes();
    if all <= memory {
        return Ok(());
    }
    let gigabytes = |bytes: u64| (bytes as f64 / f64::from(1 << 30) * 10.0).round() / 10.0;
    let (one, all, has) =
        (f64::from(limits.max_memory_gigabytes), gigabytes(all), gigabytes(memory));
    Err(format!(
        "limits.buildsAtOnce is {builds} and limits.maxMemoryGigabytes is {one}, so the builds and the exports can use {all} GB \
         together, but the server or its container has {has} GB. Set a smaller limits.buildsAtOnce or \
         limits.maxMemoryGigabytes, or give the server more memory. Leave about 4 GB for Postgres, the bucket and the two servers"
    ))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    /// The memory of a server that is sold with 8 GB: 7.7 GB.
    const SERVER: u64 = 77 * (1 << 30) / 10;

    #[test]
    fn a_wrong_place_of_the_data_is_refused() {
        let example = include_str!("../../aula-cloud-store/example/aula-cloud.jsonc");
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("aula-cloud.jsonc");
        let refused = |text: &str| {
            fs::write(&path, text).unwrap();
            let set = |_: &str| Some("set".to_owned());
            Settings::read(&path, set, SERVER).err().map(|error| error.to_string())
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
            ("\"downloadDays\"", "// \"downloadDays\"", "limits: missing field `downloadDays`"),
            (
                "AtOnce\": 16",
                "AtOnce\": 0",
                "limits.speechRequestsAtOnce: invalid value: integer `0`",
            ),
        ] {
            assert!(example.contains(from));
            fs::write(&path, example.replace(from, to)).unwrap();
            let error = Settings::read(&path, |_| Some("set".to_owned()), SERVER).err().unwrap();
            assert!(error.to_string().contains(says), "{error}");
        }
    }
    /// The examples have two builds of 2 GB, and `SERVER` runs them.
    #[test]
    fn builds_that_need_more_memory_than_the_server_has_are_refused() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("aula-cloud.jsonc");
        let one_vm = include_str!("../../../deploy/one-vm/aula-cloud.jsonc");
        for example in [include_str!("../../aula-cloud-store/example/aula-cloud.jsonc"), one_vm] {
            let read = |builds: &str| {
                let text = example.replace("\"buildsAtOnce\": 2", builds);
                fs::write(&path, text).unwrap();
                Settings::read(&path, |_| Some("set".to_owned()), SERVER).map(|_| ())
            };
            read("\"buildsAtOnce\": 2").unwrap();
            let error = read("\"buildsAtOnce\": 4").unwrap_err().to_string();
            let says = "limits.buildsAtOnce is 4 and limits.maxMemoryGigabytes is 2, so the builds and the exports can use 8 GB \
                        together, but the server or its container has 7.7 GB. Set a smaller";
            assert!(error.contains(says), "{error}");
        }
    }
}
