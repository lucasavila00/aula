//! The places of the players in the bucket: `player/<aula version>/<path>`, one player for each version of aula. The
//! list of its files, `player/<aula version>.json`, is written last: with it, the bucket has the whole player.

/// The key of the list of the files (`PlayerList` of aula-contract) of the player of aula `version`.
pub fn list(version: &str) -> String {
    format!("player/{version}.json")
}

/// The key of the file `path` of the player of aula `version`.
pub fn key(version: &str, path: &str) -> String {
    format!("player/{version}/{path}")
}
