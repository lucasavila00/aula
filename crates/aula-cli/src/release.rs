//! The files of the release, which are in this program: the JavaScript, the WebAssembly and the player.

use std::error::Error;

use aula_runtime::Release;
use serde_json::Value;

// `static FILES`: the path of each file in the package, and its bytes (build.rs).
include!(concat!(env!("OUT_DIR"), "/files.rs"));

/// `/dev/null` is no folder, so the disk can have nothing at the folder of the release.
pub const RELEASE: Release =
    Release { folder: "/dev/null/aula", files: &FILES, entry: "dist/src/run.js" };

/// The version of aula, from the `package.json` of the release.
pub fn version() -> Result<String, Box<dyn Error>> {
    let file = FILES.iter().find(|(name, _)| *name == "package.json");
    let (_, json) = file.ok_or("the release has no package.json")?;
    let json: Value = serde_json::from_slice(json)?;
    Ok(json["version"].as_str().ok_or("the package.json of the release has no version")?.to_owned())
}
