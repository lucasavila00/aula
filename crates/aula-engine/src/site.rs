//! The `site` interface: the files and the paths of a site (crates/aula-site). This file only
//! converts types; the crate has all the logic.

use crate::Component;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::aula::engine::types::NarrationLanguage;
use crate::bindings::exports::aula::engine::site::{
    BedDucks, BedMix, BundleRead, BundledContent, BundledFile, DownloadFailure, Family, Gender,
    Guest, HostedFile, LanguageFiles, LanguageInfo, MusicInstrument, MusicTrack, NamedFile,
    NarrationCatalog, PagePath, Paths, PinnedFile, PlayerPageData, PlayerPageOptions, Prepare,
    SeriesPaths, SiteHost, SiteOptions, SiteVideo, VideoPaths, Voice, VoicePins,
};
use aula_site::catalog;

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

fn voice(voice: &catalog::Voice) -> Voice {
    Voice {
        id: voice.id.to_string(),
        family: match voice.family {
            catalog::Family::Aula => Family::Aula,
            catalog::Family::Phonon => Family::Phonon,
        },
        locale: voice.locale.to_string(),
        name: voice.name.to_string(),
        gender: match voice.gender {
            catalog::Gender::Female => Gender::Female,
            catalog::Gender::Male => Gender::Male,
        },
        description: voice.description.to_string(),
        license: voice.license.to_string(),
        files: voice.all_files().into_iter().map(wit_pinned).collect(),
        notice: voice.notice().map(str::to_string),
        prepare: voice.prepare.map(|prepare| match prepare {
            catalog::Prepare::Engine => Prepare::Engine,
            catalog::Prepare::Server => Prepare::Server,
        }),
    }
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

fn page(page: aula_site::PagePath) -> PagePath {
    PagePath { href: page.href, file: page.file, root: page.root }
}

fn video(video: SiteVideo) -> aula_site::SiteVideo {
    aula_site::SiteVideo { id: video.id, views: video.views, manifest: video.manifest }
}

fn paths(paths: aula_site::SitePaths) -> Paths {
    Paths {
        series: paths
            .series
            .into_iter()
            .map(|series| SeriesPaths { id: series.id, page: page(series.page) })
            .collect(),
        videos: paths
            .videos
            .into_iter()
            .map(|video| VideoPaths {
                id: video.id,
                views: video.views.into_iter().map(page).collect(),
                bundle: video.bundle,
                manifest: video.manifest,
            })
            .collect(),
        hosted: paths.hosted.into_iter().map(hosted).collect(),
    }
}

/// The mix of aula, as the catalog gives it.
fn bed_mix() -> BedMix {
    let mix = aula_stage::music::Mix::DEFAULT;
    let ducks = aula_stage::music::Ducks::DEFAULT;
    BedMix {
        under_voice_lu: mix.under_voice,
        ducks_db: BedDucks {
            pulse: ducks.pulse,
            piano: ducks.piano,
            pad: ducks.pad,
            bass: ducks.bass,
        },
        card_duck_db: mix.card_duck,
        hold_seconds: mix.hold,
        duck_lead_seconds: mix.duck_lead,
        release_delay_seconds: mix.release_delay,
        duck_release_seconds: mix.duck_release,
    }
}

fn site_host(host: SiteHost) -> aula_site::SiteHost {
    match host {
        SiteHost::StaticHost => aula_site::SiteHost::Static,
        SiteHost::Cloud(data) => aula_site::SiteHost::Cloud(data),
    }
}

impl Guest for Component {
    fn site_paths(videos: Vec<SiteVideo>, options: SiteOptions) -> Paths {
        let videos: Vec<aula_site::SiteVideo> = videos.into_iter().map(video).collect();
        let options = aula_site::SiteOptions {
            series: options.series,
            hosted: options.hosted.into_iter().map(pinned).collect(),
            local_assets: options.local_assets,
            cloud: options.cloud,
        };
        paths(aula_site::site_paths(&videos, &options))
    }

    fn player_page(template: String, options: PlayerPageOptions) -> Result<String, Diagnostic> {
        let PlayerPageData { list, weights_url, weights, language, voices, host } = options.data;
        let page = aula_site::PlayerPage {
            title: options.title,
            video: options.video,
            base: options.base,
            head: options.head,
            data: aula_site::PlayerPageData {
                list,
                weights_url,
                weights: pinned(weights),
                language: language.into(),
                voices,
                host: site_host(host),
            },
        };
        aula_site::player_page(&template, &page).map_err(|error| crate::convert::diagnostic(&error))
    }

    fn read_bundle(id: String, manifest: String, aula: String) -> Result<BundleRead, Diagnostic> {
        let read = aula_site::read_bundle(&id, &manifest, &aula)
            .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok(BundleRead { entry: read.entry, media: read.media })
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

    fn catalog() -> NarrationCatalog {
        NarrationCatalog {
            languages: catalog::languages()
                .iter()
                .map(|language| LanguageInfo {
                    language: language.language.into(),
                    tag: language.tag.to_string(),
                    locales: language.locales.iter().map(|locale| locale.to_string()).collect(),
                    default_voice: language.default_voice.to_string(),
                })
                .collect(),
            voices: catalog::voices().iter().map(voice).collect(),
            sample_rate: catalog::SAMPLE_RATE,
            fps: catalog::FPS,
            frame_seconds: catalog::frame_seconds(),
            sentence_words: catalog::SENTENCE_WORDS as u32,
            text_models: aula_site::text_models::text_models()
                .into_iter()
                .map(|(language, files)| LanguageFiles {
                    language: language.into(),
                    files: files.into_iter().map(wit_pinned).collect(),
                })
                .collect(),
            tracks: aula_site::stems::tracks()
                .iter()
                .map(|track| MusicTrack {
                    id: track.id.to_string(),
                    instruments: track
                        .instruments
                        .iter()
                        .map(|instrument| MusicInstrument {
                            name: instrument.name.to_string(),
                            takes: instrument
                                .takes
                                .iter()
                                .map(|file| wit_pinned(catalog::pinned_file(file)))
                                .collect(),
                        })
                        .collect(),
                })
                .collect(),
            mix: bed_mix(),
        }
    }

    fn default_voice(language: NarrationLanguage) -> String {
        catalog::default_voice(language.into()).to_string()
    }

    fn voice_files(voice: String, language: NarrationLanguage) -> Result<VoicePins, Diagnostic> {
        let files = catalog::voice_files(&voice, language.into())
            .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok(VoicePins { files: files.files.into_iter().map(wit_pinned).collect(), key: files.key })
    }

    fn run_notice(voice: String, video: Option<String>) -> Option<String> {
        catalog::run_notice(&voice, video.as_deref())
    }
}
