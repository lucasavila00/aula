//! The `site` interface: the files and the paths of a site (crates/aula-site). This file only
//! converts types; the crate has all the logic.

use crate::Component;
use crate::bindings::aula::engine::files::PathKind as WitPathKind;
use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::aula::engine::types::NarrationLanguage;
use crate::bindings::exports::aula::engine::site::{
    AulaJsonFields as WitAulaJsonFields, BedDucks, BedMix, BuiltSeries, BuiltVideo, BundleRead,
    BundledVoices as WitBundledVoices, ChangeVideo, CodeText, CopyFile, DownloadFailure,
    FileRepository, Gender, Guest, HostedFile, LanguageFiles, LanguageInfo,
    ModuleKind as WitModuleKind, MusicInstrument, MusicTrack, NarrationCatalog, PagePath, Paths,
    PinnedFile, PlayerPageData, PlayerPageOptions, Provider, RepositoryInput, RepositoryPlan,
    SeriesPaths, SiteBuilt, SiteContent, SiteFile, SiteFilesOptions, SiteFilesResult, SiteHost,
    SiteOptions, SiteRemoval as WitSiteRemoval, SiteRoot as WitSiteRoot, SiteSource,
    SiteSourceVideo, SiteVideo, SpokenVoice, VideoPaths, Voice, VoicePins,
};
use aula_site::catalog;
use sha2::{Digest, Sha256};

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
        SiteHost::Dev => aula_site::SiteHost::Dev,
    }
}

fn files_options(options: SiteFilesOptions) -> aula_site::SiteFilesOptions {
    let bundled = match options.bundled {
        None | Some(WitBundledVoices::All) => None,
        Some(WitBundledVoices::Ids(ids)) => Some(ids),
    };
    aula_site::SiteFilesOptions {
        aula: options.aula,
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
                    code: one.code,
                    map: one.map,
                })
                .collect(),
            lazy: code.lazy.into_iter().map(|one| (one.module, one.imports)).collect(),
            provided: code.provided.into_iter().map(|one| (one.name, one.exports)).collect(),
            media: code.media.into_iter().map(|one| (one.path, one.bytes)).collect(),
        }),
        bundled,
        local_assets: options.local_assets,
        cloud: options.cloud,
        host: site_host(options.host),
        diagnostics: options
            .diagnostics
            .unwrap_or_default()
            .into_iter()
            .map(crate::convert::from_wit)
            .collect(),
    }
}

fn site_root(root: WitSiteRoot) -> aula_site::SiteRoot {
    match root {
        WitSiteRoot::Library => aula_site::SiteRoot::Library,
        WitSiteRoot::Series => aula_site::SiteRoot::Series,
        WitSiteRoot::Video => aula_site::SiteRoot::Video,
    }
}

fn source(source: SiteSource) -> aula_site::SiteSource {
    aula_site::SiteSource {
        root: site_root(source.root),
        title: source.title,
        description: source.description,
        description_present: source.description_present,
        language: source.language.into(),
        series: source
            .series
            .into_iter()
            .map(|series| aula_site::SiteSourceSeries {
                id: series.id,
                title: series.title,
                description: series.description,
                description_present: series.description_present,
            })
            .collect(),
    }
}

fn source_video(video: SiteSourceVideo) -> aula_site::SiteSourceVideo {
    aula_site::SiteSourceVideo {
        id: video.id,
        title: video.title,
        series: video.series,
        description: video.description,
        chapters: video.chapters,
        article: video.article,
        slides: video.slides,
        notice: video.notice,
        language: video.language.into(),
        narrator: video.narrator,
        pre_narrators: video.pre_narrators,
        music: video.music.map(|music| (music.track, music.seed)),
        file: video.file,
    }
}

fn content(content: aula_site::SiteContent) -> SiteContent {
    match content {
        aula_site::SiteContent::Text(text) => SiteContent::Text(text),
        aula_site::SiteContent::Copy(copy) => SiteContent::Copy(CopyFile {
            source: match copy.source {
                aula_site::FileRepository::Page => FileRepository::Page,
                aula_site::FileRepository::Repository => FileRepository::Repository,
            },
            file: copy.file,
        }),
        aula_site::SiteContent::Hosted(file) => SiteContent::Hosted(hosted(file)),
        aula_site::SiteContent::Code(path) => SiteContent::Code(path),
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

    fn site_files(
        videos: Vec<SiteSourceVideo>,
        source: Option<SiteSource>,
        page: String,
        page_files: Vec<String>,
        options: SiteFilesOptions,
    ) -> Result<SiteFilesResult, Diagnostic> {
        let videos: Vec<aula_site::SiteSourceVideo> =
            videos.into_iter().map(source_video).collect();
        let source = source.map(self::source);
        let built = aula_site::site_files(
            &videos,
            source.as_ref(),
            &page,
            &page_files,
            &files_options(options),
        )
        .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok(SiteFilesResult {
            files: built
                .files
                .into_iter()
                .map(|file| SiteFile {
                    path: file.path,
                    content_type: file.content_type,
                    content: content(file.content),
                })
                .collect(),
            code: built.code.into_iter().map(|(path, text)| CodeText { path, text }).collect(),
            copied: built.copied,
            built: SiteBuilt {
                root: match built.built.root {
                    aula_site::SiteRoot::Library => WitSiteRoot::Library,
                    aula_site::SiteRoot::Series => WitSiteRoot::Series,
                    aula_site::SiteRoot::Video => WitSiteRoot::Video,
                },
                series: built
                    .built
                    .series
                    .into_iter()
                    .map(|(title, videos)| BuiltSeries { title, videos })
                    .collect(),
                videos: built
                    .built
                    .videos
                    .into_iter()
                    .map(|video| BuiltVideo {
                        id: video.id,
                        title: video.title,
                        description: video.description,
                        chapters: video.chapters,
                        page: video.page,
                    })
                    .collect(),
                hosted: built.built.hosted.into_iter().map(hosted).collect(),
            },
        })
    }

    fn player_page(template: String, options: PlayerPageOptions) -> Result<String, Diagnostic> {
        let PlayerPageData { list, weights_url, weights, language, voices, host } = options.data;
        let page = aula_site::PlayerPage {
            title: options.title,
            video: options.video,
            base: options.base,
            head: options.head,
            data: aula_site::PageData {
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

    fn link_bundle(code: String, player: Vec<(String, String)>) -> String {
        aula_site::link_bundle(&code, &player)
    }

    fn hosted_files(files: Vec<PinnedFile>, cloud: Option<String>) -> Vec<HostedFile> {
        files
            .into_iter()
            .map(|file| hosted(aula_site::hosted_file(&pinned(file), cloud.as_deref())))
            .collect()
    }

    fn sha256(bytes: Vec<u8>) -> String {
        crate::check::digest_hex(&Sha256::digest(&bytes))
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

    fn site_out(repository: String, out: String) -> Result<(), Diagnostic> {
        aula_site::out::site_out(&repository, &out)
            .map_err(|error| crate::convert::diagnostic(&error))
    }

    fn site_line(out: String, videos: u32, copied: u32, bytes: u64) -> String {
        aula_site::out::site_line(&out, videos, copied, bytes)
    }

    fn download_error(url: String, reason: String) -> DownloadFailure {
        let failure = aula_site::download_failure(&url, &reason);
        DownloadFailure { message: failure.message, hint: failure.hint }
    }

    fn default_host() -> String {
        aula_site::DEFAULT_HOST.to_owned()
    }

    fn hosted_origin() -> String {
        aula_cdn::HOSTED_ORIGIN.to_owned()
    }

    fn open_host(host: String) -> String {
        aula_site::open_host(&host)
    }

    fn url_files(path: String) -> Option<Vec<String>> {
        aula_site::url_files(&path)
    }

    fn change_lines(
        repository: String,
        before: Vec<ChangeVideo>,
        after: Vec<ChangeVideo>,
        paths: Vec<String>,
    ) -> Vec<String> {
        let listed = |videos: Vec<ChangeVideo>| -> Vec<aula_site::ChangeVideo> {
            videos
                .into_iter()
                .map(|video| aula_site::ChangeVideo {
                    id: video.id,
                    title: video.title,
                    folder: video.folder,
                })
                .collect()
        };
        aula_site::change_lines(&repository, &listed(before), &listed(after), &paths)
    }

    fn cache_control(path: String, signed_in: bool) -> String {
        aula_cdn::cache_control(&path, signed_in).to_owned()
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
            cloud: parsed.cloud,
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

    fn plan_repository(input: RepositoryInput) -> RepositoryPlan {
        let repository = crate::paths::resolve("/", &input.repository);
        let folder = crate::paths::resolve("/", &input.folder);
        let entry = crate::paths::resolve("/", &input.entry);
        let inside = crate::paths::relative(&repository, &folder);
        let tree_root = if inside.is_empty() || !inside.starts_with("..") {
            repository.clone()
        } else {
            folder
        };
        let entry_path = crate::paths::relative(&tree_root, &entry);
        let mut entry_name = crate::paths::relative(&repository, &entry);
        if entry_name.is_empty() {
            entry_name = entry.clone();
        }
        let theme_path = match &input.theme_specifier {
            Some(specifier) => specifier.clone(),
            None => match &input.theme {
                Some(theme) => {
                    crate::paths::relative(&tree_root, &crate::paths::resolve("/", theme))
                }
                None => input.theme_written.clone(),
            },
        };
        let missing = if !input.entry_exists {
            let error = aula_site::aula_json::missing_module(
                &input.shown,
                aula_site::aula_json::ModuleKind::Entry,
                &input.entry_written,
                Some(&entry_name),
            );
            Some(crate::convert::diagnostic(&error))
        } else if input.theme.is_some() && !input.theme_exists {
            let theme = crate::paths::resolve("/", input.theme.as_deref().unwrap_or_default());
            let mut theme_name = crate::paths::relative(&repository, &theme);
            if theme_name.is_empty() {
                theme_name = theme;
            }
            let error = aula_site::aula_json::missing_module(
                &input.shown,
                aula_site::aula_json::ModuleKind::Theme,
                &input.theme_written,
                Some(&theme_name),
            );
            Some(crate::convert::diagnostic(&error))
        } else {
            None
        };
        RepositoryPlan { tree_root, entry_path, theme_path, entry_name, missing }
    }

    fn repository_theme_error(
        errors: Vec<Diagnostic>,
        shown: String,
        theme_written: String,
        theme_specifier: Option<String>,
    ) -> Option<Diagnostic> {
        let specifier = theme_specifier?;
        let missing = format!(
            "cannot find the package \"{specifier}\" in node_modules or the workspace packages"
        );
        let at_repository_entry = |d: &Diagnostic| {
            d.location.as_ref().is_some_and(|at| at.file == "aula-entry.ts" && at.line == 1)
        };
        if !errors.iter().any(|d| d.message == missing || at_repository_entry(d)) {
            return None;
        }
        let error = aula_site::aula_json::missing_module(
            &shown,
            aula_site::aula_json::ModuleKind::Theme,
            &theme_written,
            None,
        );
        Some(crate::convert::diagnostic(&error))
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
            sentence_words: catalog::SENTENCE_WORDS as u32,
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

    fn run_voice(
        given: Option<String>,
        recommended: String,
        language: NarrationLanguage,
        hosted: bool,
    ) -> Result<SpokenVoice, Diagnostic> {
        catalog::run_voice(given.as_deref(), &recommended, language.into(), hosted)
            .map(|(id, notice)| SpokenVoice { id, notice: notice.map(str::to_string) })
            .map_err(|error| crate::convert::diagnostic(&error))
    }

    fn run_notice(voice: String, video: Option<String>) -> Option<String> {
        catalog::run_notice(&voice, video.as_deref())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(entry_exists: bool, theme_exists: bool) -> RepositoryInput {
        RepositoryInput {
            shown: "aula.json".into(),
            repository: "/work".into(),
            folder: "/work/videos/en".into(),
            entry: "/work/videos/en/index.ts".into(),
            entry_written: "./index.ts".into(),
            theme: Some("/work/videos/en/theme.ts".into()),
            theme_written: "./theme.ts".into(),
            theme_specifier: None,
            entry_exists,
            theme_exists,
        }
    }

    #[test]
    fn plan_repository_names_the_tree_and_checks_the_entry_before_the_theme() {
        let plan = Component::plan_repository(input(false, false));
        assert_eq!(plan.tree_root, "/work");
        assert_eq!(plan.entry_path, "videos/en/index.ts");
        assert_eq!(plan.theme_path, "videos/en/theme.ts");
        assert_eq!(plan.entry_name, "videos/en/index.ts");
        let missing = plan.missing.unwrap();
        assert_eq!(missing.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            missing.message,
            r#"aula.json declares entry "./index.ts", but videos/en/index.ts does not exist"#
        );

        let plan = Component::plan_repository(input(true, false));
        let missing = plan.missing.unwrap();
        assert_eq!(missing.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            missing.message,
            r#"aula.json declares theme "./theme.ts", but videos/en/theme.ts does not exist"#
        );

        let plan = Component::plan_repository(input(true, true));
        assert!(plan.missing.is_none());
    }

    #[test]
    fn plan_repository_keeps_a_theme_specifier_and_falls_back_to_the_written_theme() {
        let mut specifier = input(true, true);
        specifier.theme = None;
        specifier.theme_written = "my-kit/theme".into();
        specifier.theme_specifier = Some("my-kit/theme".into());
        let plan = Component::plan_repository(specifier);
        assert_eq!(plan.theme_path, "my-kit/theme");
        assert!(plan.missing.is_none());

        let mut written = input(true, true);
        written.theme = None;
        written.theme_written = "my-kit/theme".into();
        let plan = Component::plan_repository(written);
        assert_eq!(plan.theme_path, "my-kit/theme");
    }

    #[test]
    fn repository_theme_error_maps_a_missing_theme_package_to_the_repository_diagnostic() {
        let message = r#"cannot find the package "missing-kit/theme" in node_modules or the workspace packages"#;
        let error = crate::convert::diagnostic(&aula_diagnostic::Diagnostic::error(message));
        let found = Component::repository_theme_error(
            vec![error],
            "aula.json".into(),
            "missing-kit/theme".into(),
            Some("missing-kit/theme".into()),
        )
        .unwrap();
        assert_eq!(found.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            found.message,
            r#"aula.json declares theme "missing-kit/theme", but it does not exist"#
        );
        let none = Component::repository_theme_error(
            vec![],
            "aula.json".into(),
            "missing-kit/theme".into(),
            Some("missing-kit/theme".into()),
        );
        assert!(none.is_none());
        let no_specifier = Component::repository_theme_error(
            vec![crate::convert::diagnostic(&aula_diagnostic::Diagnostic::error(message))],
            "aula.json".into(),
            "./theme.ts".into(),
            None,
        );
        assert!(no_specifier.is_none());
    }
}
