//! The `site` interface: the files and the paths of a site (crates/aula-site). This file only
//! converts types; the crate has all the logic.

use crate::Component;
use crate::bindings::aula::engine::files::PathKind as WitPathKind;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::aula::engine::types::NarrationLanguage;
use crate::bindings::exports::aula::engine::site::{
    AulaJsonFields as WitAulaJsonFields, BedDucks, BedMix, BundleBytes, BundleFile, BundleRead,
    BundledVoices as WitBundledVoices, CodeFile, CopyFile, FileRoot, Gender, Guest, HostedFile,
    LanguageFiles, LanguageInfo, ManifestFile, ModuleKind as WitModuleKind, MusicInstrument,
    MusicTrack, NarrationCatalog, PagePath, PageVideo, Paths, PinnedFile, PlayerPageData,
    PlayerPageOptions, Provider, SeriesPaths, SiteContent, SiteFile, SiteFilesOptions,
    SiteListedVideo as WitSiteListedVideo, SiteListing as WitSiteListing, SiteOptions,
    SiteRemoval as WitSiteRemoval, SiteRoot as WitSiteRoot, SiteSeries as WitSiteSeries, SiteVideo,
    VideoPaths, ViewName, Voice, VoicePins,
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
        notice: voice.notice().map(str::to_string),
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
        list: paths.list,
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
    let stems = match &one.music {
        None => Vec::new(),
        Some(music) => picked_stems(&music.track, &music.seed)?,
    };
    Ok(aula_site::PageVideo {
        video: video(one.video),
        title: one.title,
        description: one.description,
        labels: one.labels,
        language: one.language.into(),
        narrator: one.narrator,
        music: one.music.map(|music| (music.track, music.seed)),
        stems,
        file: one.file,
        chapters: one.chapters,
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

fn view_name(view: ViewName) -> String {
    match view {
        ViewName::Video => "video",
        ViewName::Article => "article",
        ViewName::Slides => "slides",
    }
    .to_owned()
}

fn site_root(root: WitSiteRoot) -> aula_site::SiteRoot {
    match root {
        WitSiteRoot::Library => aula_site::SiteRoot::Library,
        WitSiteRoot::Series => aula_site::SiteRoot::Series,
        WitSiteRoot::Video => aula_site::SiteRoot::Video,
    }
}

fn listed_video(video: WitSiteListedVideo) -> aula_site::SiteListedVideo {
    aula_site::SiteListedVideo {
        id: video.id,
        title: video.title,
        description: video.description,
        chapters: video.chapters,
        views: video.views.into_iter().map(view_name).collect(),
        notice: video.notice,
        markdown: video.markdown,
    }
}

fn listing(listing: WitSiteListing) -> aula_site::SiteListing {
    aula_site::SiteListing {
        root: site_root(listing.root),
        title: listing.title,
        description: listing.description,
        description_present: listing.description_present.unwrap_or(true),
        series: listing
            .series
            .into_iter()
            .map(|series| aula_site::SiteListedSeries {
                id: series.id,
                title: series.title,
                description: series.description,
                description_present: series.description_present.unwrap_or(true),
                videos: series.videos.into_iter().map(listed_video).collect(),
            })
            .collect(),
    }
}

fn legacy_listing(options: &SiteFilesOptions) -> aula_site::SiteListing {
    let series: Vec<WitSiteSeries> = options.series.clone().unwrap_or_default();
    let root = if options.video_root == Some(true) {
        aula_site::SiteRoot::Video
    } else if series.is_empty() {
        aula_site::SiteRoot::Series
    } else {
        aula_site::SiteRoot::Library
    };
    aula_site::SiteListing {
        root,
        title: options.title.clone().unwrap_or_else(|| "aula".to_owned()),
        description: None,
        description_present: false,
        series: series
            .into_iter()
            .map(|series| aula_site::SiteListedSeries {
                id: series.id,
                title: series.title,
                description: None,
                description_present: false,
                videos: Vec::new(),
            })
            .collect(),
    }
}

fn files_options(options: SiteFilesOptions) -> aula_site::SiteFilesOptions {
    let listing = match &options.listing {
        Some(listing) => self::listing(listing.clone()),
        None => legacy_listing(&options),
    };
    let bundled = match options.bundled {
        None | Some(WitBundledVoices::All) => None,
        Some(WitBundledVoices::Ids(ids)) => Some(ids),
    };
    aula_site::SiteFilesOptions {
        listing,
        aula: options.aula,
        language: options.language.into(),
        splash: options.splash,
        base: options.base,
        code: options.code.map(|code| aula_site::SiteCode {
            entry: code.entry,
            files: code
                .files
                .into_iter()
                .map(|one| aula_site::CodeOutput {
                    path: one.path,
                    module: one.module,
                    imports: one.imports,
                    inputs: one.inputs,
                })
                .collect(),
            lazy: code.lazy.into_iter().map(|one| (one.module, one.imports)).collect(),
            provided: code.provided.into_iter().map(|one| (one.name, one.exports)).collect(),
        }),
        bundled,
        local_assets: options.local_assets,
        diagnostics: options
            .diagnostics
            .unwrap_or_default()
            .into_iter()
            .map(crate::convert::from_wit)
            .collect(),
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
            aula_site::BundleFile::Code(code) => {
                BundleFile::Code(CodeFile { path: code.path, links: code.links })
            }
            aula_site::BundleFile::SourceMap(path) => BundleFile::SourceMap(path),
            aula_site::BundleFile::Markdown(id) => BundleFile::Markdown(id),
            aula_site::BundleFile::Manifest(manifest) => {
                BundleFile::Manifest(ManifestFile { head: manifest.head, files: manifest.files })
            }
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
        player: String,
        page_files: Vec<String>,
        options: SiteFilesOptions,
    ) -> Result<Vec<SiteFile>, Diagnostic> {
        let videos: Vec<aula_site::PageVideo> =
            videos.into_iter().map(page_video).collect::<Result<_, _>>()?;
        let files =
            aula_site::site_files(&videos, &page, &player, &page_files, &files_options(options))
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

    fn player_page(
        player: String,
        template: String,
        options: PlayerPageOptions,
    ) -> Result<String, Diagnostic> {
        let PlayerPageData { list, weights_url, weights, language, voices } = options.data;
        let page = aula_site::PlayerPage {
            title: options.title,
            video: options.video,
            base: options.base,
            head: options.head,
            splash: options.splash,
            data: aula_site::PageData {
                list,
                weights_url,
                weights: pinned(weights),
                language: language.into(),
                voices,
            },
        };
        aula_site::player_page(&player, &template, &page)
            .map_err(|error| crate::convert::diagnostic(&error))
    }

    fn player_manifest(aula: String) -> String {
        aula_site::player_manifest(&aula)
    }

    fn bundle_manifest(head: String, files: Vec<BundleBytes>) -> String {
        let files: Vec<(String, Vec<u8>)> =
            files.into_iter().map(|file| (file.path, file.bytes)).collect();
        aula_site::bundle_manifest(&head, &files)
    }

    fn read_bundle(id: String, manifest: String, aula: String) -> Result<BundleRead, Diagnostic> {
        let read = aula_site::read_bundle(&id, &manifest, &aula)
            .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok(BundleRead { entry: read.entry, files: read.files })
    }

    fn link_bundle(code: String, player: Vec<(String, String)>) -> String {
        aula_site::link_bundle(&code, &player)
    }

    fn hosted_files(files: Vec<PinnedFile>) -> Vec<HostedFile> {
        files.into_iter().map(|file| hosted(aula_site::hosted_file(&pinned(file)))).collect()
    }

    fn earlier_files(out: String) -> Result<WitSiteRemoval, Diagnostic> {
        use aula_site::out::{Folder, PathKind};
        struct FolderHost;
        impl Folder for FolderHost {
            fn list(&self, folder: &str) -> Result<Option<Vec<String>>, String> {
                crate::files::list(folder)
            }
            fn read(&self, path: &str) -> Result<Option<Vec<u8>>, String> {
                crate::files::read(path)
            }
            fn kind(&self, path: &str) -> Result<PathKind, String> {
                Ok(match crate::files::kind(path)? {
                    WitPathKind::File => PathKind::File,
                    WitPathKind::Folder => PathKind::Folder,
                    WitPathKind::Link => PathKind::Link,
                    WitPathKind::Nothing => PathKind::Nothing,
                })
            }
        }
        let removal = aula_site::out::earlier_files_in(&FolderHost, &out)
            .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok(WitSiteRemoval { files: removal.files, folders: removal.folders })
    }

    fn site_out(root: String, out: String) -> Result<(), Diagnostic> {
        aula_site::out::site_out(&root, &out).map_err(|error| crate::convert::diagnostic(&error))
    }

    fn site_line(out: String, videos: u32, copied: u32, bytes: u64) -> String {
        aula_site::out::site_line(&out, videos, copied, bytes)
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
            sample_rate: catalog::SAMPLE_RATE,
            fps: catalog::FPS,
            sentence_words: catalog::SENTENCE_WORDS as u32,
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

    fn run_notice(voice: String, video: Option<String>) -> Option<String> {
        catalog::run_notice(&voice, video.as_deref())
    }
}
