//! The files of the videos: `files/<hash>` of the bucket.

use serde::{Deserialize, Serialize};

/// A file that a viewer loads.
#[derive(Debug, Deserialize, Serialize)]
pub struct StoredFile {
    /// The SHA-256 of its bytes. It is the object `files/<hash>`.
    pub hash: String,
    /// Its size in bytes.
    pub size: u64,
    /// Its `Content-Type`.
    #[serde(rename = "type")]
    pub kind: String,
}

/// The key of the file `hash`.
pub fn key(hash: &str) -> String {
    format!("files/{hash}")
}
