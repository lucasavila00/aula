//! A build on a server (the variable `AULA_SERVER`): its code is of other people, so it gets only some files and addresses.

use std::collections::BTreeMap;
use std::io;

use serde::Deserialize;

use crate::Permissions;

/// The variable that a server sets.
const VARIABLE: &str = "AULA_SERVER";

/// The value of the variable, as JSON.
#[derive(Deserialize)]
pub struct Server {
    /// The origin of the server. The hosted files come from it, and not from the `cloud` of `aula.json`.
    pub cloud: String,
    /// The origins that the code can send a request to.
    origins: Vec<String>,
    /// The memory that the server gives the command, in bytes.
    memory: u64,
}

impl Server {
    /// The server that started the command, or `None` for a person.
    ///
    /// # Errors
    ///
    /// The value of the variable is wrong.
    pub fn of(variables: &BTreeMap<String, String>) -> io::Result<Option<Self>> {
        let Some(value) = variables.get(VARIABLE) else { return Ok(None) };
        serde_json::from_str(value)
            .map(Some)
            .map_err(|error| io::Error::other(format!("{VARIABLE}: {error}")))
    }

    /// The permissions of its command.
    #[must_use]
    pub fn permissions(self) -> Permissions {
        Permissions { origins: self.origins, memory: self.memory }
    }
}
