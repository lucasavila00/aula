//! The `site` interface: the files and the paths of a site (crates/aula-site). This file only
//! converts types; the crate has all the logic.

use crate::Component;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::aula::engine::types::NarrationLanguage;
use crate::bindings::exports::aula::engine::site::{BundledContent, BundledFile, Guest, NamedFile};
use aula_site::catalog;

impl Guest for Component {
    fn hosted_origin() -> String {
        aula_cdn::HOSTED_ORIGIN.to_owned()
    }

    fn named_files(files: Vec<BundledFile>) -> Result<Vec<NamedFile>, Diagnostic> {
        let files: Vec<aula_site::BundledFile> = files
            .into_iter()
            .map(|file| aula_site::BundledFile {
                path: file.path,
                content: match file.content {
                    BundledContent::Text(text) => aula_site::BundledContent::Text(text),
                    BundledContent::Sha256(sha256) => aula_site::BundledContent::Sha256(sha256),
                },
            })
            .collect();
        Ok(aula_site::named_files(&files)
            .map_err(|error| crate::convert::diagnostic(&error))?
            .into_iter()
            .map(|file| NamedFile { path: file.path, text: file.text })
            .collect())
    }

    fn catalog() -> String {
        serde_json::to_string(&aula_site::narration_catalog()).expect("the catalog is JSON")
    }

    fn default_voice(language: NarrationLanguage) -> String {
        catalog::default_voice(language.into()).to_string()
    }
}
