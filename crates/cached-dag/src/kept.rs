//! The name of the file of a kept output.

use std::path::{Path, PathBuf};

use serde::Serialize;
use sha2::digest::Output;
use sha2::{Digest, Sha256};

/// The file of the output that comes from `inputs`, in the folder of its kind: `<folder>/<SHA-256 of the inputs as JSON>`.
///
/// # Panics
///
/// `inputs` has no JSON, for example a map whose keys are no text.
#[must_use]
pub fn kept_file(folder: &Path, inputs: &impl Serialize) -> PathBuf {
    folder.join(format!("{:x}", hash(inputs)))
}

/// The hash in the name of [`kept_file`], for a program that keeps an output in its memory.
///
/// # Panics
///
/// As [`kept_file`].
#[must_use]
pub fn inputs_hash(inputs: &impl Serialize) -> [u8; 32] {
    hash(inputs).into()
}

fn hash(inputs: &impl Serialize) -> Output<Sha256> {
    Sha256::digest(serde_json::to_vec(inputs).expect("the inputs are JSON"))
}
