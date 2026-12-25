//! The `site` interface: the files and the paths of a site (crates/aula-site). This file only
//! converts types; the crate has all the logic.

use crate::Component;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::aula::engine::types::NarrationLanguage;
use crate::bindings::exports::aula::engine::site::{
    BundleRead, BundledContent, BundledFile, DownloadFailure, Formulas, Guest, HostedFile,
    LiveVoices, NamedFile, PinnedFile, PlayerPageData, PlayerPageOptions, SiteHost,
};
use aula_site::catalog;

fn live(voices: LiveVoices) -> aula_site::LiveVoices {
    let PinnedFile { host, name, bytes, sha256 } = voices.weights;
    aula_site::LiveVoices {
        weights: aula_site::PageWeights { url: voices.weights_url, host, name, bytes, sha256 },
        voices: voices.voices,
    }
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

fn site_host(host: SiteHost) -> aula_site::SiteHost {
    match host {
        SiteHost::StaticHost => aula_site::SiteHost::Static,
        SiteHost::Cloud(data) => aula_site::SiteHost::Cloud(data),
    }
}

impl Guest for Component {
    fn player_page(template: String, options: PlayerPageOptions) -> Result<String, Diagnostic> {
        let PlayerPageData { list, language, live: voices, host } = options.data;
        let page = aula_site::PlayerPage {
            title: options.title,
            video: options.video.map(|video| (video, aula_site::View::Video)),
            base: options.base,
            head: options.head,
            data: aula_site::PlayerPageData {
                list,
                language: language.into(),
                live: voices.map(live),
                host: site_host(host),
                prebuilt: None,
            },
        };
        aula_site::player_page(&template, &page).map_err(|error| crate::convert::diagnostic(&error))
    }

    fn read_bundle(id: String, manifest: String, aula: String) -> Result<BundleRead, Diagnostic> {
        let read = aula_site::read_bundle(&id, &manifest, &aula)
            .map_err(|error| crate::convert::diagnostic(&error))?;
        let aula_site::Formulas { chapters, thumbnail } = read.formulas;
        Ok(BundleRead {
            formulas: Formulas { chapters, thumbnail },
            script: read.script,
            entry: read.entry,
            media: read.media,
        })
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

    fn isolation_headers() -> Vec<(String, String)> {
        aula_site::isolation_headers()
    }

    fn catalog() -> String {
        serde_json::to_string(&aula_site::narration_catalog()).expect("the catalog is JSON")
    }

    fn default_voice(language: NarrationLanguage) -> String {
        catalog::default_voice(language.into()).to_string()
    }

    fn voice_files(
        voice: String,
        language: NarrationLanguage,
    ) -> Result<Vec<PinnedFile>, Diagnostic> {
        let files = catalog::voice_files(&voice, language.into())
            .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok(files.into_iter().map(wit_pinned).collect())
    }

    fn run_notice(voice: String, video: Option<String>) -> Option<String> {
        catalog::run_notice(&voice, video.as_deref())
    }
}
