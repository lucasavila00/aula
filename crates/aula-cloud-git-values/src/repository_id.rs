//! The id of a repository, which comes from outside. A value of this type is valid, so it can be in a path and on a
//! command line.

use std::fmt;

use serde::de::Error;
use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

/// The id of a repository, the name of its folder: 1 to 63 letters, digits, `-` and `_`. The first is a
/// letter or a digit.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, TS)]
pub struct RepositoryId(String);

/// Whether `text` can be the id or the address of a repository.
pub fn is_name(text: &str) -> bool {
    text.len() <= 63
        && text.starts_with(|c: char| c.is_ascii_alphanumeric())
        && text.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

impl RepositoryId {
    /// The id, or `None` when `text` is not a valid one.
    pub fn parse(text: &str) -> Option<Self> {
        is_name(text).then(|| Self(text.to_owned()))
    }

    /// The id as text.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for RepositoryId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl<'de> Deserialize<'de> for RepositoryId {
    fn deserialize<D: Deserializer<'de>>(text: D) -> Result<Self, D::Error> {
        let text = String::deserialize(text)?;
        Self::parse(&text)
            .ok_or_else(|| Error::custom(format!("{text:?} is no id of a repository")))
    }
}
