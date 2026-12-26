//! The files of a site: the list of every file of `aula build`, with its media type
//! and where its bytes come from, and the HTML of each page. The shell reads the built page, gives
//! it here with what its repository says, and writes each file of the list.
//!
//! The built page is a template with three slots (`{{aula:<name>}}`): the language of the page
//! (`<html lang="{{aula:lang}}">`), its title (`<title>{{aula:title}}</title>`) and its data
//! (`{{aula:data}}`, the JSON of the page's data element). The page carries the text of each
//! language, and shows the text of its `lang`: no host gives a string. Another slot is an error.

use aula_contract::{MIX_FOLDER, SavedSite, SiteMix};
use aula_diagnostic::Diagnostic;
use aula_stage::markdown;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use ts_rs::TS;

use crate::catalog::pinned_file;
use crate::catalog::{self, NarrationLanguage};
use crate::code::{hashed_name, sha256, with_hash};
use crate::out::list_name;
use crate::site_list::{SiteList, SiteListPlaylist, SiteListVideo, narration_catalog};
use crate::{HostedFile, PinnedFile, SiteOptions, encode_component, hosted_file, site_paths};

/// Where a copied file comes from: a file of the built page, or a file of the repository (an imported
/// file of a scene).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum FileRepository {
    /// A file of the built page, as `page_files` names it.
    Page,
    /// A file of the repository, as `SiteFilesOptions::media` names it.
    Repository,
}

/// A file of a site that is a copy of a file of the page or of the repository.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct CopyFile {
    /// The page or the repository.
    pub source: FileRepository,
    /// Its path there.
    pub file: String,
}

/// Where the bytes of a file of a site come from.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "tag", content = "val", rename_all = "lowercase")]
pub enum SiteContent {
    /// This text: a page, the site list, the manifest of a video bundle or `llms.txt`.
    Text(String),
    /// A copy of a file of the page or of the repository.
    Copy(CopyFile),
    /// A copy of a hosted file, read from its host (through the asset cache).
    Hosted(HostedFile),
    /// The file of a video with this name, which the CLI made (`SiteFilesOptions::saved`).
    Saved(String),
}

/// A file of a site: its path from the site root, its media type and its content.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteFile {
    /// The path from the site root, the ids as written.
    pub path: String,
    /// The media type that a server sends.
    pub content_type: String,
    /// Its content.
    pub content: SiteContent,
}

/// What the entry module of a repository exports.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum SiteRoot {
    /// A library: the landing page lists its playlists.
    Library,
    /// One playlist: its page is the root page.
    Playlist,
    /// One video: its player is the root page.
    Video,
}

/// A video of a site, with what its pages say and what it loads.
#[derive(Clone, Debug, PartialEq, Eq)]
struct PageVideo {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The first paragraph of its text: the description of its pages.
    pub description: Option<String>,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// The initial narrator.
    pub narrator: String,
    /// Its prebuilt voices.
    pub prebuilt_voices: Vec<String>,
    /// The track and the seed of its music, when it has music.
    pub music: Option<(String, String)>,
    /// The files that it plays: the clip and the picture of each `embed`, from the repository.
    pub clips: Vec<String>,
    /// The hosted files of its music: the stems of its bed.
    pub stems: Vec<PinnedFile>,
    /// How many chapters it has.
    pub chapters: u32,
}

/// A video of a repository, as the shell reads it, for `site_files`: its id, title, playlist, first
/// paragraph, chapters and what its theme asks the site to load.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteSourceVideo {
    /// The id of the video.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The id of its playlist.
    pub playlist: String,
    /// The first paragraph of its text; none when it has none or its text does not read.
    pub description: Option<String>,
    /// How many chapters it has.
    pub chapters: u32,
    /// The notice of its theme, when it has one.
    pub notice: Option<String>,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// The initial narrator.
    pub narrator: String,
    /// Its prebuilt voices.
    pub prebuilt_voices: Vec<String>,
    /// The track and the seed of its music, when it has music.
    pub music: Option<(String, String)>,
    /// The files that it plays: the clip and the picture of each `embed`, from the repository.
    pub clips: Vec<String>,
}

/// The files of the videos of a site in [`MIX_FOLDER`].
#[derive(Clone, Debug, PartialEq, Deserialize, TS)]
pub struct SavedVideos {
    /// The name of each file.
    pub files: Vec<String>,
    /// The record of each video.
    pub mix: SiteMix,
}

/// A playlist of a site's repository, for `site_files`.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteSourcePlaylist {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// Its description, when it has one.
    pub description: Option<String>,
}

/// What a site's repository is, for `site_files`.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteSource {
    /// What the repository exports.
    pub root: SiteRoot,
    /// The title of the repository.
    pub title: String,
    /// The description of the repository, when it has one.
    pub description: Option<String>,
    /// The language of the repository's `aula.json`.
    pub language: NarrationLanguage,
    /// The playlists of the repository, in order.
    pub playlists: Vec<SiteSourcePlaylist>,
}

/// A file of the code of the repository's bundle.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, TS)]
pub struct CodeOutput {
    /// Its path in the bundle.
    pub path: String,
    /// The module of the repository whose `import()` it is the entry of; none for the entry file and
    /// for a chunk of shared code.
    pub module: Option<String>,
    /// The files of the bundle that it imports with an `import` statement.
    pub imports: Vec<String>,
    /// The modules of the repository in it: an imported file of a scene is one.
    pub inputs: Vec<String>,
    /// Its text, as the bundler wrote it.
    pub code: String,
    /// Its source map.
    pub map: String,
}

/// The program that serves a site. The player reads it in the data of its page, and does for each
/// host what the host needs (ADR 43).
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(tag = "tag", content = "val", rename_all = "lowercase")]
pub enum SiteHost {
    /// A static host: `aula build`. Its pages have the version of the site, and a script that
    /// compares it with the server.
    #[serde(rename = "static-host")]
    Static,
    /// A host that follows the contract of aula-cloud (`aula build --for-server`), with the URL
    /// of its host data from the site root (`aula-host.json`).
    Cloud(String),
}

/// What a site is made with besides its videos and its page.
#[derive(Clone, Debug, PartialEq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteFilesOptions {
    /// The version of aula that makes the site: each video bundle names it.
    pub aula: String,
    /// The base path of the site; none: each page has its own.
    pub base: Option<String>,
    /// Each file that a video plays (`SiteSourceVideo::clips`), by its path from the repository, and its bytes. The
    /// caller adds them: JSON has no bytes.
    #[serde(skip)]
    pub media: Vec<(String, Vec<u8>)>,
    /// True when the page loads the hosted files from the site, which has copies of them.
    pub local_assets: bool,
    /// The aula-cloud install of the root (the `cloud` field of `aula.json`): the page loads the
    /// hosted files from it, and the copies come from it. None: their hosts.
    pub cloud: Option<String>,
    /// The program that serves the site.
    pub host: SiteHost,
    /// The files of the videos. None: the host has them (`aula build --for-server`).
    pub saved: Option<SavedVideos>,
    /// True when the browser speaks the sentences: the site has the model of the voice and the music. False: the final
    /// sounds are files.
    pub live: bool,
    /// The files of the built page that only a page whose browser speaks loads: another site has none of them.
    pub live_files: Vec<String>,
}

/// The files of a site, how many of them are copies (its media files and its hosted files), and
/// what the site is.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct SiteFiles {
    /// Every file of the site, in order.
    pub files: Vec<SiteFile>,
    /// What the site is: `aula build --for-server` writes it in its metadata file.
    pub built: SiteBuilt,
}

/// A video of a site, as the metadata file of `aula build --for-server` gives it: its id, title, first
/// paragraph, chapter count, and the path of the data of its page.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BuiltVideo {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// Its first paragraph.
    pub description: Option<String>,
    /// How many chapters it has.
    pub chapters: u32,
    /// The path of the data of its page (`PageData`), from the site root. None: the site is of a static host, whose
    /// pages have their data.
    pub page: Option<String>,
}

/// A playlist of a site, as the metadata file of `aula build --for-server` gives it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BuiltPlaylist {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// What it is about.
    pub description: Option<String>,
    /// The ids of its videos, in order.
    pub videos: Vec<String>,
}

/// What a site is: what its root is, each playlist with the ids of its videos, and each video in the
/// order of the site.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct SiteBuilt {
    /// What the site root is.
    pub root: SiteRoot,
    /// Each playlist, in order.
    pub playlists: Vec<BuiltPlaylist>,
    /// Each video.
    pub videos: Vec<BuiltVideo>,
}

/// The folder of the media files in a video bundle.
const MEDIA: &str = "media/";
/// The manifest of a video bundle, in its folder, before its hash (`hashed_name`).
const MANIFEST: &str = "aula-bundle.json";
/// The data of the page of a video for a host that writes the page, in the folder of the video, before its hash
/// (`hashed_name`).
const PAGE_FILE: &str = "page.json";
/// The attribute of the root element of a page that plays a video: the player, the article and
/// the slides of a video, and the root of a site whose root is a video. The script in the head of
/// the page starts the download of the voice only on such a page (`VIDEO_PAGE_MARK` of aula-site).
pub const VIDEO_PAGE_MARK: &str = "data-aula-video";
/// The root element of the template, with the slot of the language.
const HTML_SLOT: &str = r#"<html lang="{{aula:lang}}">"#;
/// The title of the template.
const TITLE_SLOT: &str = "<title>{{aula:title}}</title>";
/// The JSON of the page's data element.
const DATA_SLOT: &str = "{{aula:data}}";
/// The start of the head, where the base goes.
const HEAD: &str = "<head>";
/// The start of the script of the template that only the pages whose browser speaks have: it
/// downloads the weight file.
const VOICE_SCRIPT: &str = "<script data-aula-voice>";
/// The loading screens of the template: a page keeps one of them (`loading_screen`).
const SCREENS: [&str; 4] = ["list", "video", "article", "slides"];
/// The start of a slot.
const SLOT: &str = "{{aula:";
/// The slots of the template: its language, its title and its data.
const SLOTS: [&str; 3] = ["{{aula:lang}}", "{{aula:title}}", DATA_SLOT];

/// The media type of each kind of file of a site, by its extension.
const CONTENT_TYPES: &[(&str, &str)] = &[
    ("html", "text/html; charset=utf-8"),
    ("js", "text/javascript"),
    ("css", "text/css"),
    ("json", "application/json"),
    ("map", "application/json"),
    ("md", "text/markdown; charset=utf-8"),
    ("txt", "text/plain; charset=utf-8"),
    ("wasm", "application/wasm"),
    ("svg", "image/svg+xml"),
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("webp", "image/webp"),
    ("gif", "image/gif"),
    ("mp4", "video/mp4"),
    ("webm", "video/webm"),
    ("wav", "audio/wav"),
    ("mp3", "audio/mpeg"),
    ("ttf", "font/ttf"),
    ("otf", "font/otf"),
    ("woff", "font/woff"),
    ("woff2", "font/woff2"),
];

/// The media type of the file at `path`, by its extension: `application/octet-stream` for an
/// extension that the table does not have (a weight file, a source map).
pub fn content_type(path: &str) -> &'static str {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let extension = match name.rfind('.') {
        Some(dot) if dot > 0 => name[dot + 1..].to_ascii_lowercase(),
        _ => return "application/octet-stream",
    };
    CONTENT_TYPES
        .iter()
        .find(|(known, _)| *known == extension)
        .map_or("application/octet-stream", |(_, kind)| kind)
}

/// `text` with `&`, `<`, `>` and `"` escaped, for HTML.
pub fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// `value` as JSON, as `JSON.stringify` writes it.
fn json(value: &(impl Serialize + ?Sized)) -> String {
    serde_json::to_string(value).unwrap_or_default()
}

/// An error of the built page: it is not the template of this version of aula.
fn page_error(message: impl Into<String>) -> Diagnostic {
    Diagnostic::error(message).code("site-page").hint("run `pnpm --filter @beff/aula-player build`")
}

/// The built page with its data filled, ready for each page of the site (`Template::page`).
struct Template(String);

impl Template {
    /// `page` with the page data `data`.
    fn new(page: &str, data: &str) -> Result<Template, Diagnostic> {
        for slot in [HTML_SLOT, TITLE_SLOT, DATA_SLOT, HEAD] {
            if !page.contains(slot) {
                return Err(page_error(format!("the site page has no `{slot}`")));
            }
        }
        let unknown = page
            .match_indices(SLOT)
            .map(|(at, _)| &page[at..])
            .find(|slot| !SLOTS.iter().any(|known| slot.starts_with(known)));
        if let Some(slot) = unknown {
            let name = slot.split("}}").next().unwrap_or(slot);
            return Err(page_error(format!(
                "the site page has the slot `{name}}}}}`, which aula does not fill"
            )));
        }
        Ok(Template(page.replacen(DATA_SLOT, data, 1)))
    }

    /// The page in `language` with the title `title`, the root element marked when it plays a
    /// video, `<base href>` with a base, and `head` after the title.
    fn page(
        &self,
        language: &str,
        title: &str,
        video: bool,
        base: Option<&str>,
        head: &str,
    ) -> String {
        let mark = if video { format!(" {VIDEO_PAGE_MARK}") } else { String::new() };
        let html = format!(r#"<html{mark} lang="{}">"#, escape_html(language));
        let page = self.0.replacen(HTML_SLOT, &html, 1).replacen(
            TITLE_SLOT,
            &format!("<title>{}</title>{head}", escape_html(title)),
            1,
        );
        match base {
            Some(base) => page.replacen(
                HEAD,
                &format!("{HEAD}\n    <base href=\"{}\" />", escape_html(base)),
                1,
            ),
            None => page,
        }
    }
}

/// The tags of the head of a video page after its title: its Open Graph tags (its title and,
/// when it has one, its description).
fn video_head(title: &str, description: Option<&str>) -> String {
    let mut head =
        format!("\n    <meta property=\"og:title\" content=\"{}\" />", escape_html(title));
    if let Some(description) = description {
        head.push_str(&format!(
            "\n    <meta property=\"og:description\" content=\"{}\" />",
            escape_html(description)
        ));
    }
    head
}

/// The hosted files of a site with `videos` whose pages speak, sorted by SHA-256, each one time: the files of
/// the live voice of the language of the repository, and the stems of each video. Then the weight file of the voice.
fn hosted_files(
    videos: &[PageVideo],
    language: NarrationLanguage,
) -> Result<(Vec<PinnedFile>, PinnedFile), Diagnostic> {
    let mut files = catalog::voice_files(language);
    let weights = files.first().cloned().ok_or_else(|| {
        Diagnostic::error(format!("the default voice of {} has no weight file", language.tag()))
            .code("site-page")
    })?;
    files.extend(videos.iter().flat_map(|video| video.stems.iter().cloned()));
    files.sort_by(|a, b| a.sha256.cmp(&b.sha256));
    files.dedup_by(|a, b| a.sha256 == b.sha256);
    Ok((files, weights))
}

/// The program that serves a site, in the data of its page: the player does for each one what it needs
/// (ADR 43).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum PageHost {
    /// A static host (`aula build`).
    Static {
        /// A hash of the names of the files of the player and of the videos: the open page compares it
        /// with the server.
        version: String,
        /// The files of the videos, with the URL of their folder from the site root.
        saved: SavedSite,
    },
    /// A host that follows the contract of aula-cloud (`aula build --for-server`).
    Cloud {
        /// The URL of its host data from the site root (`aula-host.json`), which the player reads when
        /// the page opens.
        data: String,
        /// The id of the one video that the page plays.
        video: String,
    },
}

/// The weight file of the live voice of the language of a page.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PageWeights {
    /// Its URL, from the site root or absolute: the early script of the page downloads it.
    pub url: String,
    /// The base URL of its CDN folder on its host.
    pub host: String,
    /// Its name on the host.
    pub name: String,
    /// Its size in bytes.
    pub bytes: u32,
    /// Its SHA-256, in hex.
    pub sha256: String,
}

/// The data of a page, in the data element of its HTML: the page reads it before its site list.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PageData {
    /// The URL of the site list, from the site root or absolute.
    pub list: String,
    /// The language of the repository.
    pub language: NarrationLanguage,
    /// The weight file of the voice that the browser speaks. None: the page is prebuilt, and it only plays files.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub live: Option<PageWeights>,
    /// The program that serves the site.
    pub host: PageHost,
}

/// What the data of a page is made from (`page_data`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlayerPageData {
    /// The URL of the site list, from the site root or absolute.
    pub list: String,
    /// The language of the page.
    pub language: NarrationLanguage,
    /// The weight file of the voice that the browser speaks. None: the page is prebuilt.
    pub live: Option<PageWeights>,
    /// The files of the videos.
    pub saved: SavedSite,
}

/// The version of the site of a page: a hash of the template `template` of its player, which names
/// the files of the player, and of the URL `list` of its site list, whose name is the hash of a
/// text that names each file of the site. The player compares it with the server (ADR 43).
fn site_version(template: &str, list: &str) -> String {
    sha256(format!("{template}\n{list}").as_bytes())
}

/// The template `template` without the element that starts with the tag `start`. The element has no element of
/// its own name in it.
fn without(template: &str, start: &str) -> Result<String, Diagnostic> {
    let name = start.trim_start_matches('<').split([' ', '>']).next().unwrap_or_default();
    let end = format!("</{name}>");
    template
        .split_once(start)
        .and_then(|(before, rest)| {
            rest.split_once(&end).map(|(_, after)| format!("{before}{after}"))
        })
        .ok_or_else(|| page_error(format!("the site page has no `{start}`")))
}

/// The loading screen of `page`: the skeleton of its view.
fn loading_screen(page: &PlayerPage) -> &'static str {
    match &page.video {
        None => "list",
        Some((_, View::Video)) => "video",
        Some((_, View::Article)) => "article",
        Some((_, View::Slides)) => "slides",
    }
}

/// The JSON of the `PageData` of `page`, for a page of the template `template`.
fn page_data(page: &PlayerPage, template: &str) -> String {
    let data = &page.data;
    json(&PageData {
        list: data.list.clone(),
        language: data.language,
        live: data.live.clone(),
        host: PageHost::Static {
            version: site_version(template, &data.list),
            saved: data.saved.clone(),
        },
    })
}

/// A page of a player: its title, the video that it plays, its base (none: no `<base href>`),
/// the tags of its head after the title and its data.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlayerPage {
    /// The title of the page.
    pub title: String,
    /// The id of the video that the page plays, and the view that it shows: its root element has `VIDEO_PAGE_MARK`.
    /// None: a page of the list.
    pub video: Option<(String, View)>,
    /// The `<base href>` of the page: the site root.
    pub base: Option<String>,
    /// The tags of the head after the title.
    pub head: String,
    /// The data of the page.
    pub data: PlayerPageData,
}

/// The HTML of `page`: the template `template` (the `index.html` of a player, with its slots
/// `{{aula:<name>}}`) with every slot filled. `aula build` writes each page of a static host
/// with it. Only a page whose browser speaks has the `VOICE_SCRIPT`. Each
/// page has one loading screen (`loading_screen`). An error
/// when the template is not one of this version.
pub fn player_page(template: &str, page: &PlayerPage) -> Result<String, Diagnostic> {
    let data = page_data(page, template);
    let mut html = template.to_owned();
    if page.data.live.is_none() {
        html = without(&html, VOICE_SCRIPT)?;
    }
    let shown = loading_screen(page);
    for screen in SCREENS.into_iter().filter(|screen| *screen != shown) {
        html = without(&html, &format!("<section id=\"splash\" data-aula-screen=\"{screen}\">"))?;
    }
    Ok(Template::new(&html, &data)?.page(
        page.data.language.tag(),
        &page.title,
        page.video.is_some(),
        page.base.as_deref(),
        &page.head,
    ))
}

/// A file of a site at `path`, with the media type of its extension.
fn file(path: impl Into<String>, content: SiteContent) -> SiteFile {
    let path = path.into();
    SiteFile { content_type: content_type(&path).to_owned(), path, content }
}

/// A view of a video: a page of the site that shows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum View {
    /// The player.
    Video,
    /// The article.
    Article,
    /// The slides.
    Slides,
}

impl View {
    /// Each view, in the order of the switch of the page.
    pub const ALL: [View; 3] = [View::Video, View::Article, View::Slides];

    /// The folder of its page below the folder of the video: empty for the player.
    pub fn folder(self) -> &'static str {
        match self {
            View::Video => "",
            View::Article => "article/",
            View::Slides => "slides/",
        }
    }
}

/// The stems of the bed of the track `track` for `seed`: the take of each instrument, in the
/// order of the instruments of the track.
fn picked_stems(track_id: &str, seed: &str) -> Result<Vec<PinnedFile>, Diagnostic> {
    let error = |message: String| Diagnostic::error(message).code("music-error");
    let track = crate::stems::track(track_id)
        .ok_or_else(|| error(format!("the music library has no track {track_id}")))?;
    let takes: Vec<u32> = track.instruments.iter().map(|i| i.takes.len() as u32).collect();
    let picks = aula_stage::music::pick(seed, &takes);
    track
        .instruments
        .iter()
        .zip(picks)
        .map(|(instrument, pick)| {
            instrument.takes.get(pick as usize).map(pinned_file).ok_or_else(|| {
                error(format!("the music library has no take of {} in {track_id}", instrument.name))
            })
        })
        .collect()
}

/// The playlists of the site list: the playlists of the repository, each with its videos in order.
/// `manifests` has the name of the manifest of each of `projects`.
fn listed_playlists(
    source: &SiteSource,
    projects: &[SiteSourceVideo],
    manifests: &[String],
) -> Vec<SiteListPlaylist> {
    let videos = |id: &str| {
        projects
            .iter()
            .zip(manifests)
            .filter(|(project, _)| project.playlist == id)
            .map(|(project, manifest)| SiteListVideo {
                id: project.id.clone(),
                title: project.title.clone(),
                description: project.description.clone(),
                chapters: project.chapters,
                bundle: format!("{}/", encode_component(&project.id)),
                manifest: manifest.clone(),
            })
            .collect()
    };
    source
        .playlists
        .iter()
        .map(|playlist| SiteListPlaylist {
            id: playlist.id.clone(),
            title: playlist.title.clone(),
            description: playlist.description.clone(),
            videos: videos(&playlist.id),
        })
        .collect()
}

/// The video of a site made from the raw `project` of its repository.
fn page_video(project: &SiteSourceVideo) -> Result<PageVideo, Diagnostic> {
    let stems = match &project.music {
        None => Vec::new(),
        Some((track, seed)) => picked_stems(track, seed)?,
    };
    Ok(PageVideo {
        id: project.id.clone(),
        title: project.title.clone(),
        description: project.description.clone(),
        language: project.language,
        narrator: project.narrator.clone(),
        prebuilt_voices: project.prebuilt_voices.clone(),
        music: project.music.clone(),
        clips: project.clips.clone(),
        stems,
        chapters: project.chapters,
    })
}

/// A page of a site before the site list has its name: its path, its title, the video that it
/// plays with its view, its base and the tags of its head after the title.
struct HtmlPage<'a> {
    path: &'a str,
    title: &'a str,
    video: Option<(&'a str, View)>,
    base: Option<&'a str>,
    head: String,
}

/// What the player reads of the videos of `mix`, whose files the site has.
fn saved_site(mix: &SiteMix) -> SavedSite {
    let videos = mix.videos.iter().map(|(id, video)| (id.clone(), video.player.clone()));
    SavedSite { videos: videos.collect(), mix_folder: MIX_FOLDER.to_owned() }
}

/// The files of the site of `projects`, with the built page `page` (its `index.html`) whose files
/// are `page_files` (paths from its folder): each file of the page, the site list, on a static host the root page,
/// the page of each playlist and of each view of each video, on another host the data of the page of each video, the bundle of each video (its
/// manifest and its media files), `llms.txt`, with `local_assets` the copies of the hosted files, and the files of the
/// videos (`saved`). A site that is not `live` has no hosted file and none of `live_files`. `source` is what the repository
/// gives the site. An error when the page is not a template of this version, when `--base` does not start and end with `/`,
/// or when a site of a static host has no `saved`.
pub fn site_files(
    projects: &[SiteSourceVideo],
    source: &SiteSource,
    page: &str,
    page_files: &[String],
    options: &SiteFilesOptions,
) -> Result<SiteFiles, Diagnostic> {
    if let Some(base) = &options.base
        && !(base.starts_with('/') && base.ends_with('/'))
    {
        return Err(Diagnostic::error(format!("--base {base} must start and end with /"))
            .code("wrong-argument")
            .hint("for example --base /aula/"));
    }
    let language = source.language;
    if let Some(lost) = projects
        .iter()
        .find(|one| source.playlists.iter().all(|playlist| playlist.id != one.playlist))
    {
        return Err(
            Diagnostic::error(format!("the site lists no video {}", lost.id)).code("site-page")
        );
    }
    let page_videos: Vec<PageVideo> = projects.iter().map(page_video).collect::<Result<_, _>>()?;
    let videos = &page_videos;
    let (hosted, weights) = if !options.live {
        (Vec::new(), None)
    } else {
        let (files, weights) = hosted_files(videos, language)?;
        (files, Some(weights))
    };
    let mut bundles: Vec<SiteFile> = Vec::new();
    let mut manifests: Vec<String> = Vec::new();
    for video in videos {
        let bundle = video_bundle(video, options)?;
        manifests.push(bundle.manifest);
        bundles.extend(bundle.files);
    }
    let playlists = listed_playlists(source, projects, &manifests);
    let page_playlists: &[SiteListPlaylist] =
        if source.root == SiteRoot::Library { &playlists } else { &[] };
    let ids: Vec<String> = videos.iter().map(|video| video.id.clone()).collect();
    let paths = site_paths(
        &ids,
        &SiteOptions {
            playlists: page_playlists.iter().map(|playlist| playlist.id.clone()).collect(),
            hosted: hosted.clone(),
            local_assets: options.local_assets,
            cloud: options.cloud.clone(),
        },
    );
    let live = weights.map(|weights| PageWeights {
        // Where the page loads it from: `hosted` has it, in the order of `paths.hosted`.
        url: hosted
            .iter()
            .zip(&paths.hosted)
            .find(|(file, _)| file.sha256 == weights.sha256)
            .map_or_else(String::new, |(_, at)| at.url.clone()),
        host: weights.host,
        name: weights.name,
        bytes: weights.bytes,
        sha256: weights.sha256,
    });
    let mut files: Vec<SiteFile> = page_files
        .iter()
        .filter(|one| *one != "index.html")
        .filter(|one| options.live || !options.live_files.contains(one))
        .map(|one| {
            file(
                one.as_str(),
                SiteContent::Copy(CopyFile { source: FileRepository::Page, file: one.clone() }),
            )
        })
        .collect();
    files.extend(bundles);
    let sections = llms_sections(source, projects);
    if sections.iter().any(|section| !section.videos.is_empty()) {
        files.push(file(
            "llms.txt",
            SiteContent::Text(markdown::llms_txt(&source.title, &sections)),
        ));
    }
    if options.local_assets {
        for (local, pinned) in paths.hosted.iter().zip(&hosted) {
            files.push(file(
                local.url.as_str(),
                SiteContent::Hosted(hosted_file(pinned, options.cloud.as_deref())),
            ));
        }
    }
    for name in options.saved.iter().flat_map(|saved| &saved.files) {
        files.push(file(format!("{MIX_FOLDER}{name}"), SiteContent::Saved(name.clone())));
    }
    // The pages of a static host: the root, each playlist and each view of each video. They name the site list, so they
    // come after it. A host that follows the contract of aula-cloud writes its pages.
    let base = options.base.as_deref();
    let mut pages = Vec::new();
    if options.host == SiteHost::Static {
        let root_video = videos.first().filter(|_| source.root == SiteRoot::Video);
        pages.push(HtmlPage {
            path: "index.html",
            title: &source.title,
            video: root_video.map(|video| (video.id.as_str(), View::Video)),
            base,
            head: String::new(),
        });
        for (playlist, playlist_page) in page_playlists.iter().zip(&paths.playlists) {
            pages.push(HtmlPage {
                path: &playlist_page.file,
                title: &playlist.title,
                video: None,
                base: Some(base.unwrap_or(&playlist_page.root)),
                head: String::new(),
            });
        }
        for (video, views) in videos.iter().zip(&paths.videos) {
            for (view_page, view) in views.iter().zip(View::ALL) {
                pages.push(HtmlPage {
                    path: &view_page.file,
                    title: &video.title,
                    video: Some((&video.id, view)),
                    base: Some(base.unwrap_or(&view_page.root)),
                    head: video_head(&video.title, video.description.as_deref()),
                });
            }
        }
    }
    let mut every: Vec<String> = files
        .iter()
        .map(|one| one.path.clone())
        .chain(pages.iter().map(|page| page.path.to_owned()))
        .collect();
    // Each page of a host that follows the contract of aula-cloud plays one video, and a stranger can have the link
    // of only that one: its data and its site list are in the folder of the video, and name no other video.
    let mut own_pages = BTreeMap::new();
    if let SiteHost::Cloud(host_data) = &options.host {
        for video in playlists.iter().flat_map(|playlist| &playlist.videos) {
            let folder = format!("{}/", video.id);
            let list = json(&SiteList {
                root: SiteRoot::Video,
                title: video.title.clone(),
                description: video.description.clone(),
                playlists: vec![SiteListPlaylist {
                    id: video.id.clone(),
                    title: video.title.clone(),
                    description: None,
                    videos: vec![video.clone()],
                }],
                hosted: paths.hosted.clone(),
                catalog: narration_catalog(),
                files: every
                    .iter()
                    .filter(|path| path.starts_with(&folder) || page_files.contains(path))
                    .cloned()
                    .collect(),
            });
            let name = list_name(&list);
            let data = json(&PageData {
                list: format!("{}{name}", video.bundle),
                language,
                live: None,
                host: PageHost::Cloud { data: host_data.clone(), video: video.id.clone() },
            });
            let page = format!("{folder}{}", hashed_name(PAGE_FILE, data.as_bytes()));
            for (path, text) in [(format!("{folder}{name}"), list), (page.clone(), data)] {
                every.push(path.clone());
                files.push(file(path, SiteContent::Text(text)));
            }
            own_pages.insert(video.id.clone(), page);
        }
    }
    let list = json(&SiteList {
        root: source.root,
        title: source.title.clone(),
        description: source.description.clone(),
        playlists: playlists.clone(),
        hosted: paths.hosted.clone(),
        catalog: narration_catalog(),
        files: every,
    });
    let list_file = list_name(&list);
    files.push(file(list_file.as_str(), SiteContent::Text(list)));
    let saved = options.saved.as_ref().map(|saved| saved_site(&saved.mix));
    let data = saved.map(|saved| PlayerPageData { list: list_file, language, live, saved });
    for one in pages {
        let data = data.as_ref().ok_or_else(|| {
            Diagnostic::error("the site has no files of its videos").code("site-page")
        })?;
        let html = player_page(
            page,
            &PlayerPage {
                title: one.title.to_owned(),
                video: one.video.map(|(video, view)| (video.to_owned(), view)),
                base: one.base.map(str::to_owned),
                head: one.head,
                data: data.clone(),
            },
        )?;
        files.push(file(one.path, SiteContent::Text(html)));
    }
    let built = SiteBuilt {
        root: source.root,
        playlists: playlists
            .iter()
            .map(|playlist| BuiltPlaylist {
                id: playlist.id.clone(),
                title: playlist.title.clone(),
                description: playlist.description.clone(),
                videos: playlist.videos.iter().map(|video| video.id.clone()).collect(),
            })
            .collect(),
        videos: videos
            .iter()
            .map(|video| BuiltVideo {
                id: video.id.clone(),
                title: video.title.clone(),
                description: video.description.clone(),
                chapters: video.chapters,
                page: own_pages.get(&video.id).cloned(),
            })
            .collect(),
    };
    Ok(SiteFiles { files, built })
}

/// The bundle of a video: the name of its manifest in its folder, and its files.
struct VideoBundle {
    manifest: String,
    files: Vec<SiteFile>,
}

/// The files of a video bundle while it is made: the files of the site, and what the manifest says of each.
#[derive(Default)]
struct InBundle {
    files: Vec<SiteFile>,
    listed: Vec<BundleFile>,
}

impl InBundle {
    /// Adds the file `path` of the bundle in `folder`: `bytes` are those of `content`.
    fn add(&mut self, folder: &str, path: &str, content: SiteContent, bytes: &[u8]) {
        self.files.push(file(format!("{folder}{path}"), content));
        self.listed.push(BundleFile {
            path: path.to_owned(),
            sha256: sha256(bytes),
            bytes: bytes.len() as u64,
        });
    }
}

/// The bundle of `video` (`<id>/`): its manifest, and the files that it plays (`embed`) in `media/`. The manifest lists
/// every other file of the folder, and the file of each path in `media/`.
fn video_bundle(video: &PageVideo, options: &SiteFilesOptions) -> Result<VideoBundle, Diagnostic> {
    let id = &video.id;
    let folder = format!("{id}/");
    let mut bundle = InBundle::default();
    let mut clips: Vec<&str> = video.clips.iter().map(String::as_str).collect();
    clips.sort_unstable();
    clips.dedup();
    let mut media = BTreeMap::new();
    for one in clips {
        let (_, bytes) = options.media.iter().find(|(path, _)| path == one).ok_or_else(|| {
            Diagnostic::error(format!("the site has no bytes of the file {one}")).code("site-page")
        })?;
        let path = format!("{MEDIA}{}", with_hash(one, &sha256(bytes)));
        let copy = CopyFile { source: FileRepository::Repository, file: one.to_owned() };
        bundle.add(&folder, &path, SiteContent::Copy(copy), bytes);
        media.insert(one.to_owned(), path);
    }
    let InBundle { mut files, listed } = bundle;
    let text = json(&BundleManifest {
        aula: options.aula.clone(),
        id: id.clone(),
        title: video.title.clone(),
        description: video.description.clone(),
        language: video.language,
        narrator: video.narrator.clone(),
        prebuilt_voices: video.prebuilt_voices.clone(),
        music: video.music.clone().map(|(track, seed)| BundleMusic { track, seed }),
        chapters: video.chapters,
        media,
        files: listed,
    });
    let manifest = hashed_name(MANIFEST, text.as_bytes());
    files.insert(0, file(format!("{folder}{manifest}"), SiteContent::Text(text)));
    Ok(VideoBundle { manifest, files })
}

/// A file of a video bundle, in its manifest.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct BundleFile {
    /// Its path from the folder of the bundle.
    pub path: String,
    /// Its SHA-256, in hex.
    pub sha256: String,
    /// Its size in bytes.
    pub bytes: u64,
}

/// The music of a video, in the manifest of its bundle.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct BundleMusic {
    /// The id of the track of its bed.
    pub track: String,
    /// The seed that picks the takes of the track.
    pub seed: String,
}

/// The manifest of the bundle of a video (`aula-bundle-<hash>.json`, in the folder of the video). Each
/// path is from the folder of the bundle.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BundleManifest {
    /// The version of aula that made the bundle.
    pub aula: String,
    /// The id of the video.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The first paragraph of its text.
    pub description: Option<String>,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// The initial narrator.
    pub narrator: String,
    /// Its prebuilt voices.
    pub prebuilt_voices: Vec<String>,
    /// Its music, when it has music.
    pub music: Option<BundleMusic>,
    /// How many chapters it has.
    pub chapters: u32,
    /// The file of each clip that the video plays and of its picture (`embed`), by its path from the repository.
    #[ts(type = "Readonly<Record<string, string>>")]
    pub media: BTreeMap<String, String>,
    /// Each other file of the folder.
    pub files: Vec<BundleFile>,
}

/// The scheme of the name by which the code of a bundle imports a package that the program
/// provides: `aula-provide:@beff/aula`.
pub const PROVIDE: &str = "aula-provide:";

/// `code`, a file of the code of a bundle, with each package that the program provides linked to
/// its module: `provided` gives the name of each package and the URL of its module. A package that
/// `provided` does not name stays as it is. Neither string has a line break, so the lines of the
/// source map stay where they are.
pub fn link_bundle(code: &str, provided: &[(String, String)]) -> String {
    let mut out = code.to_owned();
    for (package, target) in provided {
        out = out.replace(&json(&format!("{PROVIDE}{package}")), &json(target));
    }
    out
}

/// The sections of `llms.txt`: the videos, each linking its article page, under the title of each
/// playlist in a library, else in one list.
fn llms_sections(source: &SiteSource, projects: &[SiteSourceVideo]) -> Vec<markdown::LlmsSection> {
    let playlists = source.playlists.iter().map(|playlist| {
        let videos: Vec<markdown::LlmsVideo> = projects
            .iter()
            .filter(|project| project.playlist == playlist.id)
            .map(|project| markdown::LlmsVideo {
                href: crate::page(&project.id, View::Article.folder()).href,
                title: project.title.clone(),
                notice: project.notice.clone(),
            })
            .collect();
        (playlist.title.clone(), videos)
    });
    if source.root == SiteRoot::Library {
        playlists
            .map(|(heading, videos)| markdown::LlmsSection { heading: Some(heading), videos })
            .collect()
    } else {
        vec![markdown::LlmsSection {
            heading: None,
            videos: playlists.flat_map(|(_, videos)| videos).collect(),
        }]
    }
}

/// True for a path of a file in a site: from its root, with `/`, and each part a name (not empty,
/// not `.` or `..`, no backslash).
fn in_site(path: &str) -> bool {
    path.split('/')
        .all(|part| !part.is_empty() && part != "." && part != ".." && !part.contains('\\'))
}

/// The files that an earlier `aula build` wrote in a folder, read from its site list `bundle` (the
/// text of its `site-<hash>.json`): the path of each, from the folder. The
/// shell removes them before it writes the new site. An error when `bundle` is not the site list
/// of a site of this version, or names a file out of the folder.
pub fn earlier_files(bundle: &str) -> Result<Vec<String>, Diagnostic> {
    #[derive(Deserialize)]
    struct Earlier {
        files: Vec<String>,
    }
    let error = |message: &str| {
        Diagnostic::error(message)
            .code("site-bundle")
            .hint("remove the output folder, then run `aula build` again")
    };
    let Earlier { files } = serde_json::from_str(bundle)
        .map_err(|_| error("the site list in the output folder does not list its files"))?;
    match files.iter().find(|path| !in_site(path)) {
        Some(path) => Err(error(&format!(
            "the site list in the output folder names a file out of it: {path}"
        ))),
        None => Ok(files),
    }
}

#[cfg(test)]
mod tests {
    use aula_contract::VideoMix;

    use super::*;

    /// A built page: the slots of the template, as the build of the page writes them.
    const PAGE: &str = concat!(
        "<!DOCTYPE html>\n<html lang=\"{{aula:lang}}\">\n  <head>\n",
        "    <script id=\"aula-page\" type=\"application/json\">{{aula:data}}</script>\n",
        "    <script data-aula-host=\"static\">check()</script>\n",
        "    <script data-aula-voice>speak()</script>\n",
        "    <title>{{aula:title}}</title>\n  </head>\n",
        "  <body>\n",
        "    <section id=\"splash\" data-aula-screen=\"list\">a list</section>\n",
        "    <section id=\"splash\" data-aula-screen=\"video\">a video</section>\n",
        "    <section id=\"splash\" data-aula-screen=\"article\">an article</section>\n",
        "    <section id=\"splash\" data-aula-screen=\"slides\">the slides</section>\n",
        "    <p><span lang=\"en\">Loading aula…</span></p></body>\n</html>\n",
    );

    fn live() -> PageWeights {
        PageWeights {
            url: "https://host.example/w".into(),
            host: "https://host.example/".into(),
            name: "w".into(),
            bytes: 3,
            sha256: "ab".into(),
        }
    }

    fn video(id: &str, full: bool) -> SiteSourceVideo {
        SiteSourceVideo {
            id: id.into(),
            title: format!("The {id}"),
            playlist: "course".into(),
            description: full.then(|| "A dot & a \"line\".".into()),
            chapters: 1,
            notice: None,
            language: NarrationLanguage::En,
            narrator: "aula/george".into(),
            prebuilt_voices: vec!["aula/george".into()],
            music: full.then(|| ("major-125".into(), "seed".into())),
            // One clip in two places of the video.
            clips: if full { vec!["intro/logo.svg".into(); 2] } else { Vec::new() },
        }
    }

    fn source() -> SiteSource {
        SiteSource {
            root: SiteRoot::Playlist,
            title: "Course".into(),
            description: None,
            language: NarrationLanguage::En,
            playlists: vec![SiteSourcePlaylist {
                id: "course".into(),
                title: "Course".into(),
                description: None,
            }],
        }
    }

    /// What the CLI made of the videos.
    fn saved() -> SavedVideos {
        let player = serde_json::json!({ "narrator": "aula/george" });
        let video = VideoMix { files: vec!["ab".into()], starts: BTreeMap::new(), player };
        let videos = BTreeMap::from([("start-here".to_owned(), video)]);
        SavedVideos { files: vec!["ab".into()], mix: SiteMix { videos } }
    }

    fn options() -> SiteFilesOptions {
        SiteFilesOptions {
            aula: "0.34.0".into(),
            base: None,
            media: vec![("intro/logo.svg".into(), b"<svg/>".to_vec())],
            local_assets: true,
            cloud: None,
            host: SiteHost::Static,
            saved: Some(saved()),
            live: true,
            live_files: vec!["aula-npm/assets/live-0a1b2c3d.js".into()],
        }
    }

    /// The options of a site whose host has the files of the videos.
    fn hosted() -> SiteFilesOptions {
        SiteFilesOptions { live: false, saved: None, ..options() }
    }

    fn page_files() -> Vec<String> {
        vec![
            "index.html".into(),
            "aula-npm/assets/index-0a1b2c3d.js".into(),
            "aula-npm/assets/live-0a1b2c3d.js".into(),
        ]
    }

    /// The name of the site list of `files`.
    fn list_of(files: &[SiteFile]) -> &str {
        let list = files.iter().find(|file| file.path.starts_with("site-"));
        &list.expect("a site list").path
    }

    fn text<'a>(files: &'a [SiteFile], path: &str) -> &'a str {
        match files.iter().find(|file| file.path == path).map(|file| &file.content) {
            Some(SiteContent::Text(text)) => text,
            other => panic!("no page at {path}: {other:?}"),
        }
    }

    /// `text` with `<origin>` for the origin of aula's host, `<sha256>` for each SHA-256 and
    /// `<hash>` for the hash in the name of a file: the manifest of the host (`hosted.tsv`) is the one place of its SHA-256 values.
    fn masked(text: &str) -> String {
        let text = text.replace(aula_cdn::HOSTED_ORIGIN, "<origin>");
        let mut out = String::new();
        let mut rest = text.as_str();
        while let Some(at) = rest.find(|c: char| c.is_ascii_hexdigit()) {
            out.push_str(&rest[..at]);
            rest = &rest[at..];
            let end = rest.find(|c: char| !c.is_ascii_hexdigit()).unwrap_or(rest.len());
            out.push_str(match end {
                64 => "<sha256>",
                8 if out.ends_with('-') && !rest[end..].starts_with('-') => "<hash>",
                _ => &rest[..end],
            });
            rest = &rest[end..];
        }
        out.push_str(rest);
        out
    }

    /// One line for each file: its path, its media type and the kind of its content.
    fn listing(files: &[SiteFile]) -> String {
        files
            .iter()
            .map(|file| {
                let kind = match &file.content {
                    SiteContent::Text(_) => "text".to_owned(),
                    SiteContent::Copy(copy) => format!("copy {:?} {}", copy.source, copy.file),
                    SiteContent::Hosted(hosted) => format!("hosted {}", hosted.url),
                    SiteContent::Saved(name) => format!("saved {name}"),
                };
                format!("{} | {} | {kind}\n", file.path, file.content_type)
            })
            .collect()
    }

    #[test]
    fn an_earlier_bundle_without_files_or_with_a_file_out_of_the_folder_is_an_error() {
        for bundle in [
            "not json",
            r#"{"videos":[{"id":"old"}]}"#,
            r#"{"files":["../x"]}"#,
            r#"{"files":["/etc/x"]}"#,
            r#"{"files":["a\\b"]}"#,
        ] {
            let error = earlier_files(bundle).unwrap_err();
            assert_eq!(error.code.as_deref(), Some("site-bundle"), "{bundle}");
        }
    }

    #[test]
    fn the_site_of_a_host_has_the_data_of_the_page_of_each_video() {
        let videos = [video("start-here", true), video("next", false)];
        let options =
            SiteFilesOptions { host: SiteHost::Cloud("aula-host.json".into()), ..hosted() };
        let library = SiteSource { root: SiteRoot::Library, ..source() };
        let site = site_files(&videos, &library, PAGE, &page_files(), &options).unwrap();
        // The host writes the pages.
        assert!(!site.files.iter().any(|file| file.path.ends_with(".html")));
        let built = site.built;
        for (id, other) in [("start-here", "next"), ("next", "start-here")] {
            let video = built.videos.iter().find(|video| video.id == id).unwrap();
            let page = video.page.as_deref().unwrap();
            assert_eq!(masked(page), format!("{id}/page-<hash>.json"));
            let data = text(&site.files, page);
            let host = format!(
                "\"host\":{{\"kind\":\"cloud\",\"data\":\"aula-host.json\",\"video\":\"{id}\"}}}}"
            );
            assert!(data.contains(&host) && !data.contains("\"live\""), "{data}");
            // Its site list is in the folder of the video. The two name no other video.
            let list = data.split("{\"list\":\"").nth(1).unwrap().split('"').next().unwrap();
            assert!(list.starts_with(&format!("{id}/site-")), "{list}");
            for text in [data, text(&site.files, list)] {
                assert!(!text.contains(&format!("\"{other}")), "{text}");
                assert!(!text.contains("Course"), "{text}");
            }
        }
        assert_eq!(built.root, SiteRoot::Library);
        assert_eq!(
            built.playlists,
            vec![BuiltPlaylist {
                id: "course".into(),
                title: "Course".into(),
                description: None,
                videos: vec!["start-here".into(), "next".into()],
            }]
        );
        let videos: Vec<(&str, u32)> =
            built.videos.iter().map(|one| (one.id.as_str(), one.chapters)).collect();
        assert_eq!(videos, vec![("start-here", 1), ("next", 1)]);
    }

    #[test]
    fn a_site_that_does_not_speak_has_no_file_that_makes_speech_and_no_music() {
        let videos = [video("start-here", true)];
        let own = SiteFilesOptions { live: false, ..options() };
        let cloud = SiteFilesOptions { host: SiteHost::Cloud("aula-host.json".into()), ..hosted() };
        for options in [own, cloud] {
            let files =
                site_files(&videos, &source(), PAGE, &page_files(), &options).unwrap().files;
            let page: Vec<&str> = files
                .iter()
                .map(|file| file.path.as_str())
                .filter(|path| !path.starts_with("start-here/") && !path.ends_with(".html"))
                .collect();
            let mix: &[&str] = if options.saved.is_some() { &["aula-mix/ab"] } else { &[] };
            let first = ["aula-npm/assets/index-0a1b2c3d.js", "llms.txt"];
            assert_eq!(page, [&first, mix, &[list_of(&files)]].concat());
            assert!(text(&files, list_of(&files)).contains("\"hosted\":[]"));
            // Of the video, only its manifest and the file of its `embed`.
            let own: Vec<String> = files
                .iter()
                .filter_map(|file| file.path.strip_prefix("start-here/"))
                .filter(|path| {
                    !path.ends_with(".html")
                        && !path.starts_with("site-")
                        && !path.starts_with("page-")
                })
                .map(masked)
                .collect();
            assert_eq!(own, ["aula-bundle-<hash>.json", "media/intro/logo-<hash>.svg"]);
            if options.saved.is_some() {
                let html = text(&files, "start-here/index.html");
                assert!(!html.contains("speak()") && !html.contains("\"live\""), "{html}");
            }
        }
    }

    #[test]
    fn the_files_of_a_site_of_two_videos_with_copies_of_the_hosted_files() {
        let videos = [video("start-here", true), video("next", false)];
        let files = site_files(&videos, &source(), PAGE, &page_files(), &options()).unwrap().files;
        assert_eq!(
            masked(&listing(&files)),
            concat!(
                "aula-npm/assets/index-<hash>.js | text/javascript | copy Page aula-npm/assets/index-<hash>.js\n",
                "aula-npm/assets/live-<hash>.js | text/javascript | copy Page aula-npm/assets/live-<hash>.js\n",
                "start-here/aula-bundle-<hash>.json | application/json | text\n",
                "start-here/media/intro/logo-<hash>.svg | image/svg+xml | copy Repository intro/logo.svg\n",
                "next/aula-bundle-<hash>.json | application/json | text\n",
                "llms.txt | text/plain; charset=utf-8 | text\n",
                "aula-cdn/aula-ost/stems/major-125-pulse-0-<hash>.wav | audio/wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-pulse-0-<hash>.wav\n",
                "aula-cdn/aula-ost/stems/major-125-pad-0-<hash>.wav | audio/wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-pad-0-<hash>.wav\n",
                "aula-cdn/aula-ost/stems/major-125-piano-1-<hash>.wav | audio/wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-piano-1-<hash>.wav\n",
                "aula-cdn/aula-ost/stems/major-125-bass-3-<hash>.wav | audio/wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-bass-3-<hash>.wav\n",
                "aula-cdn/aula-voice/models/aula-voice-george/aula-voice-<hash>.avw | application/octet-stream | hosted <origin>/aula-cdn/aula-voice/models/aula-voice-george/aula-voice-<hash>.avw\n",
                "aula-mix/ab | application/octet-stream | saved ab\n",
                "site-<hash>.json | application/json | text\n",
                "index.html | text/html; charset=utf-8 | text\n",
                "start-here/index.html | text/html; charset=utf-8 | text\n",
                "start-here/article/index.html | text/html; charset=utf-8 | text\n",
                "start-here/slides/index.html | text/html; charset=utf-8 | text\n",
                "next/index.html | text/html; charset=utf-8 | text\n",
                "next/article/index.html | text/html; charset=utf-8 | text\n",
                "next/slides/index.html | text/html; charset=utf-8 | text\n",
            )
        );
        assert_eq!(
            masked(text(&files, "start-here/article/index.html")),
            concat!(
                "<!DOCTYPE html>\n<html data-aula-video lang=\"en\">\n  <head>\n    <base href=\"../../\" />\n",
                "    <script id=\"aula-page\" type=\"application/json\">{\"list\":\"site-<hash>.json\",",
                "\"language\":\"en\",\"live\":{\"url\":\"aula-cdn/aula-voice/models/aula-voice-george/aula-voice-<hash>.avw\",\"host\":\"<origin>/aula-cdn/aula-voice/models/aula-voice-george/\",\"name\":\"aula-voice-<hash>.avw\",\"bytes\":25951920,\"sha256\":\"<sha256>\"},\"host\":{\"kind\":\"static\",\"version\":\"<sha256>\",",
                "\"saved\":{\"videos\":{\"start-here\":{\"narrator\":\"aula/george\"}},\"mixFolder\":\"aula-mix/\"}}}</script>\n",
                "    <script data-aula-host=\"static\">check()</script>\n",
                "    <script data-aula-voice>speak()</script>\n",
                "    <title>The start-here</title>\n",
                "    <meta property=\"og:title\" content=\"The start-here\" />\n",
                "    <meta property=\"og:description\" content=\"A dot &amp; a &quot;line&quot;.\" />\n  </head>\n",
                "  <body>\n    \n    \n    <section id=\"splash\" data-aula-screen=\"article\">an article</section>\n",
                "    \n    <p><span lang=\"en\">Loading aula…</span></p></body>\n</html>\n",
            )
        );
        let root = text(&files, "index.html");
        assert!(root.contains("<html lang=\"en\">\n  <head>\n    <script"), "{root}");
        assert!(root.contains("<title>Course</title>\n  </head>"), "{root}");
        assert!(text(&files, "next/index.html").contains("<title>The next</title>"));
        // `llms.txt` links the article page of each video.
        assert_eq!(
            text(&files, "llms.txt"),
            "# Course\n\n- [The start-here](start-here/article/)\n- [The next](next/article/)\n"
        );
    }

    #[test]
    fn each_file_has_the_hash_of_its_bytes_in_its_name_and_names_only_files_of_the_site() {
        let videos = [video("start-here", true), video("next", false)];
        let site = site_files(&videos, &source(), PAGE, &page_files(), &options()).unwrap();
        let bytes = |file: &SiteFile| match &file.content {
            SiteContent::Text(text) => text.clone(),
            SiteContent::Copy(_) => "<svg/>".to_owned(),
            SiteContent::Hosted(_) | SiteContent::Saved(_) => String::new(),
        };
        let mut hashed = 0;
        for file in site.files.iter().filter(|file| {
            !file.path.ends_with(".html")
                && file.path != "llms.txt"
                && !file.path.starts_with("aula-")
        }) {
            let hash = &sha256(bytes(file).as_bytes())[..8];
            assert!(file.path.contains(&format!("-{hash}.")), "{} {hash}", file.path);
            hashed += 1;
        }
        // The list, two manifests and the picture.
        assert_eq!(hashed, 1 + 2 + 1);
        // The page names the list, the list the manifests, and a manifest its files.
        let list = list_of(&site.files);
        // The next build removes each file that the list names.
        let other = site.files.iter().filter(|one| one.path != list).map(|one| &one.path);
        let mut named = earlier_files(text(&site.files, list)).unwrap();
        let mut other: Vec<String> = other.cloned().collect();
        named.sort();
        other.sort();
        assert_eq!(named, other);
        assert!(text(&site.files, "index.html").contains(&format!("{{\"list\":\"{list}\",")));
        for one in &site.files {
            let Some((id, name)) = one.path.split_once("/aula-bundle-") else { continue };
            assert!(
                text(&site.files, list)
                    .contains(&format!("\"bundle\":\"{id}/\",\"manifest\":\"aula-bundle-{name}\"")),
                "{}",
                one.path
            );
            let manifest: serde_json::Value =
                serde_json::from_str(text(&site.files, &one.path)).unwrap();
            for file in manifest["files"].as_array().unwrap() {
                let path = format!("{id}/{}", file["path"].as_str().unwrap());
                let file_of = site.files.iter().find(|file| file.path == path).unwrap();
                assert_eq!(file["sha256"], sha256(bytes(file_of).as_bytes()));
                assert_eq!(file["bytes"], bytes(file_of).len());
            }
        }
    }

    #[test]
    fn a_manifest_says_what_the_video_is_and_names_its_clips() {
        let videos = [video("start-here", true)];
        let files = site_files(&videos, &source(), PAGE, &page_files(), &options()).unwrap().files;
        let at = files.iter().find(|file| file.path.contains("/aula-bundle-")).unwrap();
        let logo = hashed_name("media/intro/logo.svg", b"<svg/>");
        let start = concat!(
            "{\"aula\":\"0.34.0\",\"id\":\"start-here\",\"title\":\"The start-here\",",
            "\"description\":\"A dot & a \\\"line\\\".\",\"language\":\"en\",\"narrator\":\"aula/george\",\"prebuiltVoices\":[\"aula/george\"],",
            "\"music\":{\"track\":\"major-125\",\"seed\":\"seed\"},\"chapters\":1,",
        );
        let media = format!("\"media\":{{\"intro/logo.svg\":\"{logo}\"}},");
        let manifest = text(&files, &at.path);
        assert!(manifest.starts_with(&format!("{start}{media}")), "{manifest}");
    }

    #[test]
    fn a_linked_file_imports_the_packages_of_the_player_and_keeps_its_lines() {
        // A text of the video that names the package stays as it is.
        let code = "import { m } from \"aula-provide:@beff/aula\";\nimport x from \"aula-provide:@beff/aula-method\";\nvar a = 'from \"@beff/aula\"';\n";
        let player = [("@beff/aula".to_owned(), "../assets/1/aula.js".to_owned())];
        assert_eq!(
            link_bundle(code, &player),
            "import { m } from \"../assets/1/aula.js\";\nimport x from \"aula-provide:@beff/aula-method\";\nvar a = 'from \"@beff/aula\"';\n"
        );
    }

    #[test]
    fn a_slot_other_than_the_language_the_title_and_the_data_is_an_error() {
        let videos = [video("a", false)];
        let unknown = PAGE.replace("</body>", "{{aula:splash.loadingAula}}</body>");
        let error =
            site_files(&videos, &source(), &unknown, &page_files(), &options()).unwrap_err();
        assert_eq!(error.code.as_deref(), Some("site-page"));
        assert!(error.message.contains("`{{aula:splash.loadingAula}}`"), "{}", error.message);
    }

    #[test]
    fn a_player_page_fills_every_slot() {
        let page = PlayerPage {
            title: "Finance".into(),
            video: None,
            base: Some("/players/0.34.0/".into()),
            head: String::new(),
            data: PlayerPageData {
                list: "/v/k3j9/site.json".into(),
                language: NarrationLanguage::En,
                live: Some(live()),
                saved: saved_site(&saved().mix),
            },
        };
        let html = player_page(PAGE, &page).unwrap();
        assert!(!html.contains("{{aula:"), "{html}");
        assert!(html.contains("<base href=\"/players/0.34.0/\" />"), "{html}");
        assert!(html.contains("{\"list\":\"/v/k3j9/site.json\","), "{html}");
    }

    #[test]
    fn a_page_has_the_skeleton_of_its_view() {
        for (view, name) in [
            (None, "list"),
            (Some(View::Video), "video"),
            (Some(View::Article), "article"),
            (Some(View::Slides), "slides"),
        ] {
            let page = PlayerPage {
                title: "A".into(),
                video: view.map(|view| ("a".into(), view)),
                base: None,
                head: String::new(),
                data: PlayerPageData {
                    list: "site-1.json".into(),
                    language: NarrationLanguage::En,
                    live: None,
                    saved: saved_site(&saved().mix),
                },
            };
            let html = player_page(PAGE, &page).unwrap();
            let screens = html.split("data-aula-screen=\"").skip(1);
            let screens: Vec<_> = screens.map(|rest| rest.split('"').next().unwrap()).collect();
            assert_eq!(screens, [name]);
        }
    }

    #[test]
    fn the_version_of_a_page_is_of_its_player_and_its_list() {
        let page = |list: &str, title: &str| PlayerPage {
            title: title.into(),
            video: None,
            base: None,
            head: String::new(),
            data: PlayerPageData {
                list: list.into(),
                language: NarrationLanguage::En,
                live: Some(live()),
                saved: saved_site(&saved().mix),
            },
        };
        let version = |template: &str, list: &str, title: &str| {
            let html = player_page(template, &page(list, title)).unwrap();
            html.split("\"version\":").nth(1).unwrap()[..66].to_owned()
        };
        let first = version(PAGE, "site-1.json", "A");
        assert_eq!(first, version(PAGE, "site-1.json", "B"));
        assert_ne!(first, version(PAGE, "site-2.json", "A"));
        assert_ne!(first, version(&PAGE.replace("</body>", " </body>"), "site-1.json", "A"));
    }
}
