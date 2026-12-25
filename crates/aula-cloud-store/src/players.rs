//! The places of the players in the bucket: `npm/<aula version>/<path>`, one player for each version of aula. The
//! record `npm/<aula version>.json` is written last: with it, the bucket has the whole player.

use serde::{Deserialize, Serialize};

/// The key of the record of the player of aula `version`.
pub fn record(version: &str) -> String {
    format!("npm/{version}.json")
}

/// The key of the file `path` of the player of aula `version`.
pub fn key(version: &str, path: &str) -> String {
    format!("npm/{version}/{path}")
}

/// The record of a player: the paths of its pages.
#[derive(Deserialize, Serialize)]
pub struct Pages {
    /// The page of the whole player.
    pub full: String,
    /// The page of the small player: a card, and a page of another site.
    pub lite: String,
}
