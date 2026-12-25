//! The Landlock layer is Linux only (`kernel.rs`). aula-cloud runs on Linux; this stub lets the crate compile
//! elsewhere, for example on a developer's Mac. Each function refuses: there is no build without the layer.

use std::io;
use std::path::Path;

use tokio::process::{Child, Command};
use url::Url;

/// What an aula program reaches. The Linux layer uses each field; here it is only the shape.
pub struct Reach<'a> {
    pub program: &'a Path,
    pub folders: [&'a Path; 3],
    pub origin: &'a Url,
}

/// Fails: aula-cloud runs only on Linux.
///
/// # Errors
///
/// Always, on a system that is not Linux.
pub fn check() -> Result<(), String> {
    Err("aula-cloud runs on Linux: it keeps each build in its folders with Landlock".to_owned())
}

/// Fails: aula-cloud runs only on Linux.
pub fn spawn(_command: Command, _reach: &Reach<'_>) -> io::Result<Child> {
    Err(io::Error::other("aula-cloud runs on Linux: it starts no build on this system"))
}
