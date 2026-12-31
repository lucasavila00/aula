//! The name of the file of a kept output.

use std::path::{Path, PathBuf};

use serde::Serialize;
use sha2::{Digest, Sha256};

/// The file of the output that comes from `inputs`, in the folder of its kind: `<folder>/<SHA-256 of the inputs as JSON>`.
///
/// # Panics
///
/// `inputs` has no JSON, for example a map whose keys are no text.
#[must_use]
pub fn kept_file(folder: &Path, inputs: &impl Serialize) -> PathBuf {
    let inputs = serde_json::to_vec(inputs).expect("the inputs are JSON");
    folder.join(format!("{:x}", Sha256::digest(inputs)))
}
