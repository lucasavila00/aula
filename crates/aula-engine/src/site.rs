//! The `site` interface: the files and the paths of a site (crates/aula-site). This file only
//! converts types; the crate has all the logic.

use crate::Component;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::aula::engine::types::NarrationLanguage;
use crate::bindings::exports::aula::engine::site::{
    AulaJsonFields as WitAulaJsonFields, BedDucks, BedMix, BundleFile, BundlePaths,
    BundledVoices as WitBundledVoices, CodeFile, CopyFile, FileRoot, Gender, Guest, HostedFile,
    LanguageFiles, LanguageInfo, ModuleKind as WitModuleKind, MusicInstrument, MusicTrack,
    NarrationCatalog, PagePath, PageVideo, Paths, PinnedFile, Provider, SeriesPaths, SiteContent,
    SiteFile, SiteFilesOptions, SiteOptions, SiteVideo, VideoPaths, Voice, VoicePins,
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
        provider: match voice.provider {
            catalog::Provider::Aula => Provider::Aula,
            catalog::Provider::Phonon => Provider::Phonon,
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
    }
}

fn hosted(file: aula_site::HostedFile) -> HostedFile {
    HostedFile { path: file.path, url: file.url, bytes: file.bytes, sha256: file.sha256 }
}

fn page(page: aula_site::PagePath) -> PagePath {
    PagePath { href: page.href, file: page.file, root: page.root }
}

fn video(video: SiteVideo) -> aula_site::SiteVideo {
    aula_site::SiteVideo { id: video.id, views: video.views, markdown: video.markdown }
}

fn paths(paths: aula_site::SitePaths) -> Paths {
    Paths {
        bundle: paths.bundle,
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
                markdown: video.markdown.map(page),
            })
            .collect(),
        hosted: paths.hosted.into_iter().map(hosted).collect(),
    }
}

/// The stems of the bed of the track `track` for `seed`: the take of each instrument, in the
/// order of the instruments of the track.
fn picked_stems(track_id: &str, seed: &str) -> Result<Vec<aula_site::PinnedFile>, Diagnostic> {
    let track = aula_site::stems::track(track_id).ok_or_else(|| {
        crate::convert::err_code(
            format!("the music library has no track {track_id}"),
            None,
            "music-error",
        )
    })?;
    let takes: Vec<u32> = track.instruments.iter().map(|i| i.takes.len() as u32).collect();
    let picks = aula_stage::music::pick(seed, &takes);
    track
        .instruments
        .iter()
        .zip(picks)
        .map(|(instrument, pick)| {
            instrument.takes.get(pick as usize).map(|file| file.file()).ok_or_else(|| {
                crate::convert::err_code(
                    format!("the music library has no take of {} in {track_id}", instrument.name),
                    None,
                    "music-error",
                )
            })
        })
        .collect()
}

fn page_video(one: PageVideo) -> Result<aula_site::PageVideo, Diagnostic> {
    let stems = match one.music {
        None => Vec::new(),
        Some(music) => picked_stems(&music.track, &music.seed)?,
    };
    Ok(aula_site::PageVideo {
        video: video(one.video),
        title: one.title,
        description: one.description,
        labels: one.labels,
        language: one.language.into(),
        voice: one.voice,
        narrator: one.narrator,
        stems,
    })
}

/// The mix of aula, as the catalog gives it.
fn bed_mix() -> BedMix {
    let mix = aula_stage::music::Mix::DEFAULT;
    let ducks = aula_stage::music::Ducks::DEFAULT;
    BedMix {
        level_db: mix.level,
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

fn files_options(options: SiteFilesOptions) -> aula_site::SiteFilesOptions {
    aula_site::SiteFilesOptions {
        title: options.title,
        language: options.language.into(),
        splash: options.splash,
        base: options.base,
        video_root: options.video_root,
        series: options
            .series
            .into_iter()
            .map(|series| aula_site::SiteSeries { id: series.id, title: series.title })
            .collect(),
        code: options.code.map(|code| aula_site::SiteCode { entry: code.entry, files: code.files }),
        media: options.media,
        bundled: options.bundled,
        local_assets: options.local_assets,
    }
}

fn content(content: aula_site::SiteContent) -> SiteContent {
    match content {
        aula_site::SiteContent::Text(text) => SiteContent::Text(text),
        aula_site::SiteContent::Copy(copy) => SiteContent::Copy(CopyFile {
            source: match copy.source {
                aula_site::FileRoot::Page => FileRoot::Page,
                aula_site::FileRoot::Root => FileRoot::Root,
            },
            file: copy.file,
        }),
        aula_site::SiteContent::Hosted(file) => SiteContent::Hosted(hosted(file)),
        aula_site::SiteContent::Bundle(file) => SiteContent::Bundle(match file {
            aula_site::BundleFile::SiteBundle(bundle) => BundleFile::SiteBundle(BundlePaths {
                paths: paths(bundle.paths),
                code: bundle.code,
                files: bundle.files,
            }),
            aula_site::BundleFile::Code(code) => {
                BundleFile::Code(CodeFile { path: code.path, assets: code.assets })
            }
            aula_site::BundleFile::SourceMap(path) => BundleFile::SourceMap(path),
            aula_site::BundleFile::Markdown(id) => BundleFile::Markdown(id),
            aula_site::BundleFile::Llms => BundleFile::Llms,
        }),
    }
}

impl Guest for Component {
    fn site_paths(videos: Vec<SiteVideo>, options: SiteOptions) -> Paths {
        let videos: Vec<aula_site::SiteVideo> = videos.into_iter().map(video).collect();
        let options = aula_site::SiteOptions {
            build: options.build,
            series: options.series,
            hosted: options.hosted.into_iter().map(pinned).collect(),
            local_assets: options.local_assets,
        };
        paths(aula_site::site_paths(&videos, &options))
    }

    fn site_files(
        videos: Vec<PageVideo>,
        page: String,
        page_files: Vec<String>,
        options: SiteFilesOptions,
    ) -> Result<Vec<SiteFile>, Diagnostic> {
        let videos: Vec<aula_site::PageVideo> =
            videos.into_iter().map(page_video).collect::<Result<_, _>>()?;
        let files = aula_site::site_files(&videos, &page, &page_files, &files_options(options))
            .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok(files
            .into_iter()
            .map(|file| SiteFile {
                path: file.path,
                content_type: file.content_type,
                content: content(file.content),
            })
            .collect())
    }

    fn hosted_files(files: Vec<PinnedFile>) -> Vec<HostedFile> {
        files.into_iter().map(|file| hosted(aula_site::hosted_file(&pinned(file)))).collect()
    }

    fn earlier_files(bundle: String) -> Result<Vec<String>, Diagnostic> {
        aula_site::earlier_files(&bundle).map_err(|error| crate::convert::diagnostic(&error))
    }

    fn isolation_headers() -> Vec<(String, String)> {
        aula_site::isolation_headers()
    }

    fn aula_json(shown: String, text: Option<String>) -> Result<WitAulaJsonFields, Diagnostic> {
        let parsed = aula_site::aula_json::read(&shown, text.as_deref())
            .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok(WitAulaJsonFields {
            entry: parsed.entry,
            theme: parsed.theme,
            theme_is_package: parsed.theme_is_package,
            language: parsed.language.into(),
            bundle_voices: parsed.bundle_voices.map(|voices| match voices {
                aula_site::aula_json::BundledVoices::All => WitBundledVoices::All,
                aula_site::aula_json::BundledVoices::Ids(ids) => WitBundledVoices::Ids(ids),
            }),
            warnings_are_errors: parsed.warnings_are_errors,
        })
    }

    fn missing_module(
        shown: String,
        kind: WitModuleKind,
        written: String,
        module: Option<String>,
    ) -> Diagnostic {
        let kind = match kind {
            WitModuleKind::Entry => aula_site::aula_json::ModuleKind::Entry,
            WitModuleKind::Theme => aula_site::aula_json::ModuleKind::Theme,
        };
        let error = aula_site::aula_json::missing_module(&shown, kind, &written, module.as_deref());
        crate::convert::diagnostic(&error)
    }

    fn unresolved_theme(shown: String, folder: String, specifier: String) -> Diagnostic {
        let error = aula_site::aula_json::unresolved_theme(&shown, &folder, &specifier);
        crate::convert::diagnostic(&error)
    }

    fn catalog() -> NarrationCatalog {
        NarrationCatalog {
            languages: catalog::languages()
                .iter()
                .map(|language| LanguageInfo {
                    language: language.language.into(),
                    tag: language.tag.to_string(),
                    locales: language.locales.iter().map(|locale| locale.to_string()).collect(),
                    aula_voice: wit_pinned(language.aula_voice.file()),
                })
                .collect(),
            voices: catalog::voices().iter().map(voice).collect(),
            sample_rate: aula_voice_tts::SAMPLE_RATE,
            fps: aula_stage::chapter::FPS as u32,
            chunk_words: crate::sentences::CHUNK_WORDS as u32,
            default_voice: catalog::default_voice().to_string(),
            taggers: aula_site::taggers::taggers()
                .into_iter()
                .map(|(language, tagger)| LanguageFiles {
                    language: language.into(),
                    files: tagger.files().into_iter().map(wit_pinned).collect(),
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
                                .map(|file| wit_pinned(file.file()))
                                .collect(),
                        })
                        .collect(),
                })
                .collect(),
            mix: bed_mix(),
        }
    }

    fn voice_files(voice: String, language: NarrationLanguage) -> Result<VoicePins, Diagnostic> {
        let files = catalog::voice_files(&voice, language.into())
            .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok(VoicePins { files: files.files.into_iter().map(wit_pinned).collect(), key: files.key })
    }

    fn run_voice(
        given: Option<String>,
        recommended: String,
        language: NarrationLanguage,
    ) -> Result<Voice, Diagnostic> {
        catalog::run_voice(given.as_deref(), &recommended, language.into())
            .map(voice)
            .map_err(|error| crate::convert::diagnostic(&error))
    }
}
