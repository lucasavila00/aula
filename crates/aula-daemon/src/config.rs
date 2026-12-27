//! The settings of aula on the computer of a person, in `~/.config/aula/config.jsonc`. They are for all their projects, so
//! `aula.json` has none of them. The file does not have to be there.

use std::collections::BTreeMap;
use std::fmt::Display;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use aula_contract::{COMPUTER_SETTINGS, MaxMemoryGigabytes};
use aula_results::{CacheLimits, FolderLimit};
use jsonc_parser::{ParseOptions, parse_to_serde_value};
use serde::Deserialize;

/// The most memory of a command with `--isolation sandbox`, when the file has none.
const SANDBOX_MEMORY: u64 = 4 << 30;

/// The settings file of a computer.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    /// The limits of the folders of the asset cache.
    #[serde(default)]
    pub cache: CacheLimits<Option<FolderLimit>>,
    /// The most memory of one process of aula.
    pub max_memory_gigabytes: Option<MaxMemoryGigabytes>,
}

impl Config {
    /// The path of the file, for a person with the home folder `home` and the environment `variables`.
    #[must_use]
    pub fn path(home: &str, variables: &BTreeMap<String, String>) -> PathBuf {
        // The rule of XDG: a path that is not absolute does not count.
        let folder = variables.get("XDG_CONFIG_HOME").map(PathBuf::from);
        let folder = folder.filter(|folder| folder.is_absolute());
        folder.map_or_else(
            || Path::new(home).join(COMPUTER_SETTINGS),
            |folder| folder.join("aula/config.jsonc"),
        )
    }

    /// The most memory of a process that runs a command, in bytes. `None`: that of the computer.
    #[must_use]
    pub fn max_memory(&self, sandbox: bool) -> Option<u64> {
        let own = self.max_memory_gigabytes.map(MaxMemoryGigabytes::bytes);
        own.or_else(|| sandbox.then_some(SANDBOX_MEMORY))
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
        let config: Option<Self> =
            parse_to_serde_value(&text, &ParseOptions::default()).map_err(|error| wrong(&error))?;
        let config = config.unwrap_or_default();
        config.cache.check().map_err(|why| wrong(&why))?;
        Ok(config)
    }
}
