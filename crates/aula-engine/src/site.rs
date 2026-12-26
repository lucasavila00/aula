//! The `site` interface: the files and the paths of a site (crates/aula-site). This file only
//! converts types; the crate has all the logic.

use crate::Component;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::aula::engine::types::NarrationLanguage;
use crate::bindings::exports::aula::engine::site::{
    BundledContent, BundledFile, DownloadFailure, Guest, HostedFile, NamedFile, PageWeights,
    PinnedFile, PlayerPageData, PlayerPageOptions,
};
use aula_site::catalog;

fn weights(file: PageWeights) -> aula_site::PageWeights {
    let PageWeights { url, host, name, bytes, sha256 } = file;
    aula_site::PageWeights { url, host, name, bytes, sha256 }
}

fn pinned(file: PinnedFile) -> aula_site::PinnedFile {
    aula_site::PinnedFile {
        host: file.host,
        name: file.name,
        bytes: file.bytes,
        sha256: file.sha256,
    }
}

fn wit_pinned(file: aula_site::PinnedFile) -> PinnedFile {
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
    fn player_page(template: String, options: PlayerPageOptions) -> Result<String, Diagnostic> {
        let PlayerPageData { list, language, live, saved } = options.data;
        let saved = serde_json::from_str(&saved).map_err(|error| {
            let message = format!("the files of the videos are not of the contract: {error}");
            crate::convert::err_code(message, None, "site-page")
        })?;
        let page = aula_site::PlayerPage {
            title: options.title,
            video: options.video.map(|video| (video, aula_site::View::Video)),
            base: options.base,
            head: options.head,
            data: aula_site::PlayerPageData {
                list,
                language: language.into(),
                live: live.map(weights),
                saved,
            },
        };
        aula_site::player_page(&template, &page).map_err(|error| crate::convert::diagnostic(&error))
    }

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
