//! The files of the videos: `files/<name>` of the bucket.

use serde::{Deserialize, Serialize};

/// A file that a viewer loads.
#[derive(Debug, Deserialize, Serialize)]
pub struct StoredFile {
    /// The SHA-256 of its bytes, and the extension of a clip or of a PNG file. It is the object `files/<name>`.
    pub name: String,
    /// Its size in bytes.
    pub size: u64,
    /// Its `Content-Type`.
    #[serde(rename = "type")]
    pub kind: String,
}

/// The key of the file `name`.
pub fn key(name: &str) -> String {
    format!("files/{name}")
}
