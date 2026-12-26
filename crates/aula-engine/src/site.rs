//! The `site` interface: the files and the paths of a site (crates/aula-site). This file only
//! converts types; the crate has all the logic.

use crate::Component;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::aula::engine::types::NarrationLanguage;
use crate::bindings::exports::aula::engine::site::{
    BundledContent, BundledFile, DownloadFailure, Guest, HostedFile, NamedFile, PinnedFile,
};
use aula_site::catalog;

fn pinned(file: PinnedFile) -> aula_contract::PinnedFile {
    aula_contract::PinnedFile {
        host: file.host,
        name: file.name,
        bytes: file.bytes,
        sha256: file.sha256,
    }
}

fn wit_pinned(file: aula_contract::PinnedFile) -> PinnedFile {
    PinnedFile { host: file.host, name: file.name, bytes: file.bytes, sha256: file.sha256 }
}

fn hosted(file: aula_site::HostedFile) -> HostedFile {
    HostedFile {
        path: file.path,
        url: file.url,
        key: file.key,
        bytes: file.bytes,
        sha256: file.sha256,
    }
}

impl Guest for Component {
    fn hosted_files(files: Vec<PinnedFile>, cloud: Option<String>) -> Vec<HostedFile> {
        files
            .into_iter()
            .map(|file| hosted(aula_site::hosted_file(&pinned(file), cloud.as_deref())))
            .collect()
    }

    fn download_error(url: String, reason: String) -> DownloadFailure {
        let failure = aula_site::download_failure(&url, &reason);
        DownloadFailure { message: failure.message, hint: failure.hint }
    }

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

    fn voice_files(language: NarrationLanguage) -> Vec<PinnedFile> {
        catalog::voice_files(language.into()).into_iter().map(wit_pinned).collect()
    }
}
