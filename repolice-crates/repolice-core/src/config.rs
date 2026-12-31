//! `repolice.json`: which packages repolice looks at.
use serde::Deserialize;

use crate::pair::Package;

/// The file `repolice.json`, at the root of the repository.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    /// The manifests of the root whose workspace members are the packages.
    pub workspaces: Vec<Workspace>,
    /// The packages that no rule looks at.
    exclude: Vec<Package>,
}

/// A manifest of the root that has workspace members.
#[derive(Clone, Copy, Deserialize)]
pub enum Workspace {
    /// The workspace of cargo.
    #[serde(rename = "Cargo.toml")]
    Cargo,
    /// The workspace of pnpm.
    #[serde(rename = "package.json")]
    Pnpm,
}

impl Config {
    /// Reads the text of `repolice.json`.
    pub fn parse(text: &str) -> Result<Self, String> {
        serde_json::from_str(text).map_err(|error| format!("repolice.json is wrong: {error}."))
    }

    /// The packages that the rules look at: all the workspace members `members` but the excluded ones, sorted.
    pub fn packages(&self, mut members: Vec<Package>) -> Result<Vec<Package>, String> {
        if let Some(package) = self.exclude.iter().find(|package| !members.contains(package)) {
            return Err(format!(
                "repolice.json excludes `{package}`, but no workspace member has this path. Correct it or delete it."
            ));
        }
        members.retain(|member| !self.exclude.contains(member));
        members.sort();
        members.dedup();
        Ok(members)
    }
}
