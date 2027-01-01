//! The settings of aula on the computer of a person, in `~/.config/aula/config.jsonc`. They are for all their projects, so
//! `aula.json` has none of them. The file does not have to be there.

use std::fmt::Display;
use std::fs;
use std::io::ErrorKind;
use std::num::NonZeroU32;
use std::path::Path;

use aula_contract::asset_cache::{CacheLimit, CacheLimits};
use aula_contract::{MaxMemoryGigabytes, settings_file};
use cached_dag::{Folder, FolderLimit};
use serde::Deserialize;

/// `limits.maxMemoryGigabytes` on a computer whose person gives none, in bytes.
const MAX_MEMORY: u64 = 4 << 30;

/// The settings file of a computer.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ComputerSettings {
    /// The limits of the folders of the asset cache.
    #[serde(default)]
    cache: CacheLimits<Option<CacheLimit>>,
    /// The other limits.
    #[serde(default)]
    limits: Limits,
}

/// `limits` of the file.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Limits {
    speech_requests_at_once: Option<NonZeroU32>,
    /// The most memory of one process of aula.
    max_memory_gigabytes: Option<MaxMemoryGigabytes>,
}

/// `limits.speechRequestsAtOnce` on a computer whose person gives none.
const SPEECH_REQUESTS_AT_ONCE: NonZeroU32 = NonZeroU32::new(8).unwrap();

impl ComputerSettings {
    /// The sentences that a command asks of the speech server at the same time.
    #[must_use]
    pub fn speech_requests_at_once(&self) -> NonZeroU32 {
        self.limits.speech_requests_at_once.unwrap_or(SPEECH_REQUESTS_AT_ONCE)
    }

    /// The most memory of a process that runs a command, in bytes.
    #[must_use]
    pub fn max_memory(&self) -> u64 {
        self.limits.max_memory_gigabytes.map_or(MAX_MEMORY, MaxMemoryGigabytes::bytes)
    }

    /// The folder of each kind of result in the asset cache `cache`, with its limit.
    pub(crate) fn folders(&self, cache: &Path) -> Vec<Folder> {
        let folders = self.cache.or_built_in().folders().into_iter();
        let folder = |(name, limit): (&str, CacheLimit)| Folder {
            path: cache.join(name),
            limit: FolderLimit { bytes: limit.bytes(), unused: limit.unused() },
        };
        folders.map(folder).collect()
    }

    /// The settings in the file `path`. With no file, there are none.
    ///
    /// # Errors
    ///
    /// The file cannot be read, or a setting is wrong. The text says which one, and what to do.
    pub fn read(path: &Path) -> Result<Self, String> {
        let wrong = |why: &dyn Display| {
            let path = path.display();
            format!(
                "error: the settings file {path} is wrong: {why}\n  fix: correct the file, or remove it"
            )
        };
        let text = match fs::read_to_string(path) {
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Self::default()),
            text => text.map_err(|error| wrong(&error))?,
        };
        // A file with only comments has no settings.
        let config: Option<Self> = settings_file::read(&text).map_err(|error| wrong(&error))?;
        let config = config.unwrap_or_default();
        config.cache.check().map_err(|why| wrong(&why))?;
        Ok(config)
    }
}

#[cfg(test)]
mod tests {
    use std::fs::File;
    use std::time::{Duration, SystemTime};

    use cached_dag::clean;

    use super::*;

    const DAY: Duration = Duration::from_secs(24 * 60 * 60);

    /// The files of a real disk, with the limits of a computer whose person gives none.
    #[test]
    fn only_the_folders_of_the_results_are_cleaned() {
        let cache = tempfile::tempdir().unwrap();
        let cache = cache.path();
        let write = |path: &str| {
            let path = cache.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, [0; 5000]).unwrap();
            path
        };
        let results = [
            "aula-speech/a",
            "aula-measured/a.json",
            "aula-check/a",
            "aula-draw/a",
            "aula-mix/a",
            "aula-render/a",
            "aula-sound/a",
        ]
        .map(write);
        let cdn = write("cdn/a/voice.bin");
        let packages = write("aula-packages/a");
        let there = || results.each_ref().map(|path| path.exists());
        let start = SystemTime::now();
        let folders = ComputerSettings::default().folders(cache);
        let clean_on = |day| clean(&folders, start + DAY * day).unwrap();

        clean_on(29);
        assert_eq!(there(), [true; 7]);
        for used in &results[1..] {
            File::open(used).unwrap().set_modified(start + DAY * 20).unwrap();
        }
        clean_on(32);
        assert_eq!(there(), [true; 7]);
        clean_on(51);
        assert_eq!(there(), [true, false, false, false, false, false, false]);
        clean_on(91);
        assert_eq!(there(), [false; 7]);
        assert!(cdn.exists() && packages.exists() && cache.join("aula-measured").exists());
    }
}
