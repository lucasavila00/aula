//! The files of a site: the list of every file of `aula build` and `aula dev`, with its media type
//! and where its bytes come from, and the HTML of each page. The shell reads the built page, gives
//! it here with what its repository says, and writes or serves each file of the list.
//!
//! The built page is a template with three slots (`{{aula:<name>}}`): the language of the page
//! (`<html lang="{{aula:lang}}">`), its title (`<title>{{aula:title}}</title>`) and its data
//! (`{{aula:data}}`, the JSON of the page's data element). The page carries the text of each
//! language, and shows the text of its `lang`: no host gives a string. Another slot is an error.

use aula_diagnostic::{Diagnostic, Severity};
use aula_media::is_asset_file;
use aula_stage::markdown;

use crate::catalog::pinned_file;
use crate::catalog::{self, NarrationLanguage, Voice};
use crate::code::{NamedCode, hashed_name, named_code, sha256, with_hash};
use crate::out::list_name;
use crate::{HostedFile, PinnedFile, SiteOptions, SitePaths, SiteVideo, hosted_file, site_paths};

/// Where a copied file comes from: a file of the built page, or a file of the repository (an imported
/// file of a scene).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FileRepository {
    /// A file of the built page, as `page_files` names it.
    Page,
    /// A file of the repository's bundle, as `SiteFilesOptions::inputs` names it.
    Repository,
}

/// A file of a site that is a copy of a file of the page or of the repository.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CopyFile {
    /// The page or the repository.
    pub source: FileRepository,
    /// Its path there.
    pub file: String,
}

/// Where the bytes of a file of a site come from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SiteContent {
    /// This text: a page, the site list, the manifest of a video bundle or `llms.txt`.
    Text(String),
    /// A copy of a file of the page or of the repository.
    Copy(CopyFile),
    /// A copy of a hosted file, read from its host (through the asset cache).
    Hosted(HostedFile),
    /// The text of the code of the repository at this path in `SiteFiles::code`: the bundles of
    /// many videos can have it.
    Code(String),
}

/// A file of a site: its path from the site root, its media type and its content.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteFile {
    /// The path from the site root, the ids as written.
    pub path: String,
    /// The media type that a server sends.
    pub content_type: String,
    /// Its content.
    pub content: SiteContent,
}

/// What the entry module of a repository exports.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SiteRoot {
    /// A library: the landing page lists its series.
    Library,
    /// One series: its page is the root page.
    Series,
    /// One video: its player is the root page.
    Video,
}

impl SiteRoot {
    /// `"library"`, `"series"` or `"video"`, as the site list names it.
    fn name(self) -> &'static str {
        match self {
            SiteRoot::Library => "library",
            SiteRoot::Series => "series",
            SiteRoot::Video => "video",
        }
    }
}

/// A video in the listing of a site.
#[derive(Clone, Debug, PartialEq, Eq)]
struct SiteListedVideo {
    /// The id of the video.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The first paragraph of its text.
    pub description: Option<String>,
    /// Its chapter count, without the title card.
    pub chapters: u32,
    /// Its views, in the order of `VIEWS`.
    pub views: Vec<String>,
    /// The notice of its theme, when it has one.
    pub notice: Option<String>,
}

/// A series in the listing of a site.
#[derive(Clone, Debug, PartialEq, Eq)]
struct SiteListedSeries {
    /// The id of the series.
    pub id: String,
    /// Its title.
    pub title: String,
    /// Its description, when it has one.
    pub description: Option<String>,
    /// True when the listing has a `description` key (a null, not an absent field).
    pub description_present: bool,
    /// Its listed videos, in order.
    pub videos: Vec<SiteListedVideo>,
}

/// What a site lists.
#[derive(Clone, Debug, PartialEq, Eq)]
struct SiteListing {
    /// What the repository exports.
    pub root: SiteRoot,
    /// The title of the repository.
    pub title: String,
    /// The description of the repository, when it has one.
    pub description: Option<String>,
    /// True when the listing has a `description` key (a null, not an absent field).
    pub description_present: bool,
    /// Its series, in order.
    pub series: Vec<SiteListedSeries>,
}

/// A video of a site, with what its pages say and what it loads.
#[derive(Clone, Debug, PartialEq, Eq)]
struct PageVideo {
    /// Its paths, as `site_paths` takes them.
    pub video: SiteVideo,
    /// Its title.
    pub title: String,
    /// The first paragraph of its text: the description of its pages.
    pub description: Option<String>,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// The initial narrator.
    pub narrator: String,
    /// The voices that a host prepares before playback.
    pub pre_narrators: Vec<String>,
    /// The track and the seed of its music, when it has music.
    pub music: Option<(String, String)>,
    /// The hosted files of its music: the stems of its bed.
    pub stems: Vec<PinnedFile>,
    /// The module of its `AulaVideo` call, from the repository.
    pub file: String,
    /// The module of each of its chapters, from the repository.
    pub chapters: Vec<String>,
}

/// A video of a repository, as the shell reads it, for `site_files`: its id, title, series, first
/// paragraph, chapters and what its theme asks the site to show and load.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteSourceVideo {
    /// The id of the video.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The id of its series.
    pub series: String,
    /// The first paragraph of its text; none when it has none or its text does not read.
    pub description: Option<String>,
    /// The module of each of its chapters, from the repository.
    pub chapters: Vec<String>,
    /// True when its theme shows its article page.
    pub article: bool,
    /// True when its theme shows its slides page.
    pub slides: bool,
    /// The notice of its theme, when it has one.
    pub notice: Option<String>,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// The initial narrator.
    pub narrator: String,
    /// The voices that a host prepares before playback.
    pub pre_narrators: Vec<String>,
    /// The track and the seed of its music, when it has music.
    pub music: Option<(String, String)>,
    /// The module of its `AulaVideo` call, from the repository.
    pub file: String,
}

/// A series of a site's repository, for `site_files`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteSourceSeries {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// Its description, when it has one.
    pub description: Option<String>,
    /// True when the JSON has a `description` key (a null, not an absent field).
    pub description_present: bool,
}

/// What a site's repository is, for `site_files`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteSource {
    /// What the repository exports.
    pub root: SiteRoot,
    /// The title of the repository.
    pub title: String,
    /// The description of the repository, when it has one.
    pub description: Option<String>,
    /// True when the JSON has a `description` key (a null, not an absent field).
    pub description_present: bool,
    /// The language of the repository's `aula.json`.
    pub language: NarrationLanguage,
    /// The series of the repository, in order.
    pub series: Vec<SiteSourceSeries>,
}

/// A file of the code of the repository's bundle.
#[derive(Clone, Debug, PartialEq, Eq)]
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

/// The code of the repository's bundle: its entry file, each of its files, and the modules that each
/// module of the repository imports with `import()`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteCode {
    /// The entry file.
    pub entry: String,
    /// Each file.
    pub files: Vec<CodeOutput>,
    /// Each module of the repository and the modules that it imports with `import()`.
    pub lazy: Vec<(String, Vec<String>)>,
    /// Each package that the player provides, and the names that it exports.
    pub provided: Vec<(String, Vec<String>)>,
    /// Each file that a scene imports, by its path from the repository, and its bytes.
    pub media: Vec<(String, Vec<u8>)>,
}

/// The program that serves a site. The player reads it in the data of its page, and does for each
/// host what the host needs (ADR 43).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SiteHost {
    /// A static host: `aula build`. Its pages have the version of the site, and a script that
    /// compares it with the server.
    Static,
    /// A host that follows the contract of aula-cloud (`aula build --json-metadata`), with the URL
    /// of its host data from the site root (`aula-host.json`).
    Cloud(String),
    /// `aula dev`, which sends each change to the open page.
    Dev,
}

/// What a site is made with besides its videos and its page.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteFilesOptions {
    /// The version of aula that makes the site: each video bundle names it.
    pub aula: String,
    /// The base path of the site; none: each page has its own.
    pub base: Option<String>,
    /// The code of the repository (none: a site of diagnostics).
    pub code: Option<SiteCode>,
    /// The voices of `bundle.voices` of `aula.json` (`--copy-cdn`); none: every voice.
    pub bundled: Option<Vec<String>>,
    /// True when the page loads the hosted files from the site, which has copies of them.
    pub local_assets: bool,
    /// The aula-cloud install of the root (the `cloud` field of `aula.json`): the page loads the
    /// hosted files from it, and the copies come from it. None: their hosts.
    pub cloud: Option<String>,
    /// The program that serves the site.
    pub host: SiteHost,
    /// The diagnostics of a site that has them: the site list carries them.
    pub diagnostics: Vec<Diagnostic>,
}

/// The files of a site, how many of them are copies (its media files and its hosted files), and
/// what the site is.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteFiles {
    /// Every file of the site, in order.
    pub files: Vec<SiteFile>,
    /// The path and the text of each file of the code of the repository (`SiteContent::Code`).
    pub code: Vec<(String, String)>,
    /// The number of files that are copies of a file of the repository or of a host.
    pub copied: u32,
    /// What the site is: `aula build --json-metadata` writes it in its metadata file.
    pub built: SiteBuilt,
}

/// A video of a site, as the metadata file of `aula build --json-metadata` gives it: its id, title, first
/// paragraph, chapter count, and the path of the page of its player from the site root (it ends
/// with `/`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BuiltVideo {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// Its first paragraph.
    pub description: Option<String>,
    /// How many chapters it has.
    pub chapters: u32,
    /// The path of the page of its player, from the site root.
    pub page: String,
}

/// What a site is: what its root is, each series with the ids of its videos, each video in the
/// order of the site, and each hosted file that a player of the site can load.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteBuilt {
    /// What the site root is.
    pub root: SiteRoot,
    /// Each series that has a video, with the ids of its videos, in order.
    pub series: Vec<(String, Vec<String>)>,
    /// Each video.
    pub videos: Vec<BuiltVideo>,
    /// Each hosted file that a player of the site can load: the voices of the site in the
    /// language of each video, the taggers and the stems.
    pub hosted: Vec<HostedFile>,
}

/// The folder of the code in a video bundle.
const CODE: &str = "code/";
/// The folder of the media files in a video bundle.
const MEDIA: &str = "media/";
/// The manifest of a video bundle, in its folder, before its hash (`hashed_name`).
const MANIFEST: &str = "aula-bundle.json";
/// The version of the format of a video bundle: the player refuses another.
pub const BUNDLE_FORMAT: u32 = 2;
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
/// The start of the script of the template that only the pages of a static host have.
const STATIC_SCRIPT: &str = "<script data-aula-host=\"static\">";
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

/// `text` as a JSON string, as `JSON.stringify` writes it.
fn json_string(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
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

/// The voices of a site, the default voice of `language` first, then each voice of `bundled`
/// (every voice with no `bundled`).
fn site_voices(options: &SiteFilesOptions, language: NarrationLanguage) -> Vec<&'static Voice> {
    let default = catalog::default_voice(language);
    let first = catalog::voice(default).into_iter();
    first
        .chain(catalog::voices().iter().filter(move |voice| {
            voice.id != default
                && options
                    .bundled
                    .as_ref()
                    .is_none_or(|bundled| bundled.iter().any(|id| id == voice.id))
        }))
        .collect()
}

/// The hosted files of a site with `videos`, sorted by SHA-256, each one time: the weight file of
/// the default voice of the language of the repository, the files of each voice of the site in the
/// language of each video, the files of the tagger of the language of each video, and the stems
/// of each video. A voice that a video starts with and that the site does not bundle is an error.
fn hosted_files(
    videos: &[PageVideo],
    options: &SiteFilesOptions,
    language: NarrationLanguage,
) -> Result<(Vec<PinnedFile>, PinnedFile), Diagnostic> {
    let in_site = site_voices(options, language);
    for video in videos {
        if video.narrator.starts_with("cloud-")
            || in_site.iter().any(|one| one.id == video.narrator)
        {
            continue;
        }
        return Err(Diagnostic::error(format!(
            "video \"{}\" starts with \"{}\", but the site bundles only the voices in bundle.voices of aula.json, and \"{}\" is not there",
            video.video.id, video.narrator, video.narrator
        ))
        .code("wrong-argument")
        .hint(format!("add \"{}\" to bundle.voices of aula.json", video.narrator)));
    }
    let weights = catalog::voice(catalog::default_voice(language))
        .and_then(|voice| voice.files_in(language).into_iter().next())
        .ok_or_else(|| {
            Diagnostic::error(format!("the default voice of {} has no weight file", language.tag()))
                .code("site-page")
        })?;
    let mut files = vec![weights.clone()];
    for video in videos {
        for voice in &in_site {
            files.extend(voice.files_in(video.language));
        }
        if let Some(tagger) = crate::taggers::tagger(video.language) {
            files.extend(tagger.files());
        }
        files.extend(video.stems.iter().cloned());
    }
    files.sort_by(|a, b| a.sha256.cmp(&b.sha256));
    files.dedup_by(|a, b| a.sha256 == b.sha256);
    Ok((files, weights))
}

/// The data of a page (`PageData` of aula-project): the URL of its site list, its weight file
/// (the URL where the page loads it, and its pin), its language, and the voices of the dialog of
/// the voices.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PageData {
    /// The URL of the site list, from the site root or absolute.
    pub list: String,
    /// The URL of the weight file, from the site root or absolute.
    pub weights_url: String,
    /// The pin of the weight file: aula-voice's file in the language of the page.
    pub weights: PinnedFile,
    /// The language of the page.
    pub language: NarrationLanguage,
    /// The voices that the page offers.
    pub voices: Vec<String>,
    /// The program that serves the site.
    pub host: SiteHost,
}

/// The version of the site of a page: a hash of the template `template` of its player, which names
/// the files of the player, and of the URL `list` of its site list, whose name is the hash of a
/// text that names the files of each video. The player compares it with the server (ADR 43).
fn site_version(template: &str, list: &str) -> String {
    sha256(format!("{template}\n{list}").as_bytes())
}

/// The template `template` without the script of `STATIC_SCRIPT`.
fn without_static_script(template: &str) -> Result<String, Diagnostic> {
    let end = "</script>";
    template
        .split_once(STATIC_SCRIPT)
        .and_then(|(before, rest)| {
            rest.split_once(end).map(|(_, after)| format!("{before}{after}"))
        })
        .ok_or_else(|| page_error(format!("the site page has no `{STATIC_SCRIPT}`")))
}

/// The JSON of `data`, for the data element of a page of the template `template`.
fn page_data(data: &PageData, template: &str) -> String {
    let file = &data.weights;
    let mut out = format!(
        "{{\"list\":{},\"weights\":{{\"url\":{},\"host\":{},\"name\":{},\"bytes\":{},\"sha256\":{}}},\"language\":{}",
        json_string(&data.list),
        json_string(&data.weights_url),
        json_string(&file.host),
        json_string(&file.name),
        file.bytes,
        json_string(&file.sha256),
        json_string(data.language.info().id)
    );
    let list: Vec<String> = data.voices.iter().map(|voice| json_string(voice)).collect();
    out.push_str(&format!(",\"voices\":[{}]", list.join(",")));
    let host = match &data.host {
        SiteHost::Static => {
            let version = site_version(template, &data.list);
            format!("{{\"kind\":\"static\",\"version\":{}}}", json_string(&version))
        }
        SiteHost::Cloud(url) => format!("{{\"kind\":\"cloud\",\"data\":{}}}", json_string(url)),
        SiteHost::Dev => "{\"kind\":\"dev\"}".to_owned(),
    };
    out.push_str(&format!(",\"host\":{host}}}"));
    out
}

/// A page of a player: its title, whether it plays a video, its base (none: no `<base href>`),
/// the tags of its head after the title and its data.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlayerPage {
    /// The title of the page.
    pub title: String,
    /// True when the page plays a video: its root element has `VIDEO_PAGE_MARK`.
    pub video: bool,
    /// The `<base href>` of the page: the site root.
    pub base: Option<String>,
    /// The tags of the head after the title.
    pub head: String,
    /// The data of the page.
    pub data: PageData,
}

/// The HTML of `page`: the template `template` (the `index.html` of a player, with its slots
/// `{{aula:<name>}}`) with every slot filled. `aula build`, `aula dev` and a host of players write
/// each page with it. An error when the template is not one of this version.
pub fn player_page(template: &str, page: &PlayerPage) -> Result<String, Diagnostic> {
    let data = page_data(&page.data, template);
    let template = match page.data.host {
        SiteHost::Static => Template::new(template, &data)?,
        SiteHost::Cloud(_) | SiteHost::Dev => {
            Template::new(&without_static_script(template)?, &data)?
        }
    };
    Ok(template.page(
        page.data.language.tag(),
        &page.title,
        page.video,
        page.base.as_deref(),
        &page.head,
    ))
}

/// A file of a site at `path`, with the media type of its extension.
fn file(path: impl Into<String>, content: SiteContent) -> SiteFile {
    let path = path.into();
    SiteFile { content_type: content_type(&path).to_owned(), path, content }
}

/// A view of a video that its theme shows, with its name in the listing and the path of its page
/// below the folder of the video.
struct SiteView {
    name: &'static str,
    path: &'static str,
}

/// The views that the theme of `video` shows, in the order of `VIEWS`: the player, the article
/// and the slides.
fn views_of(video: &SiteSourceVideo) -> Vec<SiteView> {
    let mut views = vec![SiteView { name: "video", path: "" }];
    if video.article {
        views.push(SiteView { name: "article", path: "article/" });
    }
    if video.slides {
        views.push(SiteView { name: "slides", path: "slides/" });
    }
    views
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

/// The site listing of `projects` under `source`: the series of the repository that have a listed
/// video, each with its videos in order.
fn site_listing(source: &SiteSource, projects: &[SiteSourceVideo]) -> SiteListing {
    let series = source
        .series
        .iter()
        .filter_map(|series| {
            let videos: Vec<SiteListedVideo> = projects
                .iter()
                .filter(|project| project.series == series.id)
                .map(|project| SiteListedVideo {
                    id: project.id.clone(),
                    title: project.title.clone(),
                    description: project.description.clone(),
                    chapters: project.chapters.len() as u32,
                    views: views_of(project).iter().map(|view| view.name.to_owned()).collect(),
                    notice: project.notice.clone(),
                })
                .collect();
            if videos.is_empty() {
                return None;
            }
            Some(SiteListedSeries {
                id: series.id.clone(),
                title: series.title.clone(),
                description: series.description.clone(),
                description_present: series.description_present,
                videos,
            })
        })
        .collect();
    SiteListing {
        root: source.root,
        title: source.title.clone(),
        description: source.description.clone(),
        description_present: source.description_present,
        series,
    }
}

/// The video of a site made from the raw `project` of its repository.
fn page_video(project: &SiteSourceVideo) -> Result<PageVideo, Diagnostic> {
    let views = views_of(project);
    let stems = match &project.music {
        None => Vec::new(),
        Some((track, seed)) => picked_stems(track, seed)?,
    };
    Ok(PageVideo {
        video: SiteVideo {
            id: project.id.clone(),
            views: views.iter().map(|view| view.path.to_owned()).collect(),
            manifest: String::new(),
        },
        title: project.title.clone(),
        description: project.description.clone(),
        language: project.language,
        narrator: project.narrator.clone(),
        pre_narrators: project.pre_narrators.clone(),
        music: project.music.clone(),
        stems,
        file: project.file.clone(),
        chapters: project.chapters.clone(),
    })
}

/// A page of a site before the site list has its name: its path, its title, whether it plays a
/// video, its base and the tags of its head after the title.
struct HtmlPage<'a> {
    path: &'a str,
    title: &'a str,
    video: bool,
    base: Option<&'a str>,
    head: String,
}

/// The files of the site of `projects`, with the built page `page` (its `index.html`) whose files
/// are `page_files` (paths from its folder): each file of the page, the root page, the site list,
/// the page of each series and of each view of each video, the bundle of each video (its
/// manifest, its code and its media files), `llms.txt` and, with
/// `local_assets`, the copies of the hosted files. `source` is what the repository gives the site:
/// none for a site of diagnostics. An error when the page is not a template of this version, when
/// `--base` does not start and end with `/`, when a video needs a voice that the site does not
/// bundle, or when `narrator` is not a voice of aula of the language of the site. With no videos
/// and no diagnostics, the site has no files.
pub fn site_files(
    projects: &[SiteSourceVideo],
    source: Option<&SiteSource>,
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
    let diagnostics = !options.diagnostics.is_empty();
    if !diagnostics && projects.is_empty() && source.is_some() {
        let built = SiteBuilt {
            root: SiteRoot::Series,
            series: Vec::new(),
            videos: Vec::new(),
            hosted: Vec::new(),
        };
        return Ok(SiteFiles { files: Vec::new(), code: Vec::new(), copied: 0, built });
    }
    let empty = SiteSource {
        root: SiteRoot::Series,
        title: "aula".to_owned(),
        description: None,
        description_present: false,
        language: NarrationLanguage::En,
        series: Vec::new(),
    };
    let source = match source {
        Some(source) if !diagnostics => source,
        _ => &empty,
    };
    let language = source.language;
    let listing = site_listing(source, if diagnostics { &[] } else { projects });
    let page_videos: Vec<PageVideo> = if diagnostics {
        Vec::new()
    } else {
        projects.iter().map(page_video).collect::<Result<_, _>>()?
    };
    let videos = &page_videos;
    let (hosted, weights) = hosted_files(videos, options, language)?;
    let code = match &options.code {
        Some(code) if !diagnostics => Some((code, named_code(code)?)),
        _ => None,
    };
    let mut bundles: Vec<SiteFile> = Vec::new();
    let mut site_videos: Vec<SiteVideo> = Vec::new();
    for video in videos {
        let mut site_video = video.video.clone();
        if let Some((code, named)) = &code {
            let bundle = video_bundle(video, &listing, code, named, options)?;
            site_video.manifest = bundle.manifest;
            bundles.extend(bundle.files);
        }
        site_videos.push(site_video);
    }
    let page_series: &[SiteListedSeries] =
        if listing.root == SiteRoot::Library { &listing.series } else { &[] };
    let paths = site_paths(
        &site_videos,
        &SiteOptions {
            series: page_series.iter().map(|series| series.id.clone()).collect(),
            hosted: hosted.clone(),
            local_assets: options.local_assets,
            cloud: options.cloud.clone(),
        },
    );
    // The weight file where the page loads it from: `hosted` has it, in the order of `paths.hosted`.
    let url = hosted
        .iter()
        .zip(&paths.hosted)
        .find(|(file, _)| file.sha256 == weights.sha256)
        .map_or("", |(_, at)| at.url.as_str());
    // The voices of the dialog of the voices: the voices of the site that speak its language,
    // the default voice first.
    let voices = site_voices(options, language)
        .into_iter()
        .filter(|voice| voice.speaks(language))
        .map(|voice| voice.id.to_owned())
        .collect();
    let mut files: Vec<SiteFile> = page_files
        .iter()
        .filter(|one| *one != "index.html")
        .map(|one| {
            file(
                one.as_str(),
                SiteContent::Copy(CopyFile { source: FileRepository::Page, file: one.clone() }),
            )
        })
        .collect();
    files.extend(bundles);
    let sections = llms_sections(&listing, &paths);
    if sections.iter().any(|section| !section.videos.is_empty()) {
        files.push(file(
            "llms.txt",
            SiteContent::Text(markdown::llms_txt(&listing.title, &sections)),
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
    // The pages: the root, each series and each view of each video. They name the site list, so
    // they come after it.
    let base = options.base.as_deref();
    let mut pages = vec![HtmlPage {
        path: "index.html",
        title: &listing.title,
        video: listing.root == SiteRoot::Video,
        base,
        head: String::new(),
    }];
    for (series, series_paths) in page_series.iter().zip(&paths.series) {
        pages.push(HtmlPage {
            path: &series_paths.page.file,
            title: &series.title,
            video: false,
            base: Some(base.unwrap_or(&series_paths.page.root)),
            head: String::new(),
        });
    }
    for (video, video_paths) in videos.iter().zip(&paths.videos) {
        for view_page in &video_paths.views {
            pages.push(HtmlPage {
                path: &view_page.file,
                title: &video.title,
                video: true,
                base: Some(base.unwrap_or(&view_page.root)),
                head: video_head(&video.title, video.description.as_deref()),
            });
        }
    }
    let every: Vec<String> = files
        .iter()
        .map(|one| one.path.clone())
        .chain(pages.iter().map(|page| page.path.to_owned()))
        .collect();
    let list = site_list_json(&listing, &paths, &every, options);
    let data = PageData {
        list: list_name(&list),
        weights_url: url.to_owned(),
        weights,
        language,
        voices,
        host: options.host.clone(),
    };
    files.push(file(data.list.as_str(), SiteContent::Text(list)));
    for one in pages {
        let html = player_page(
            page,
            &PlayerPage {
                title: one.title.to_owned(),
                video: one.video,
                base: one.base.map(str::to_owned),
                head: one.head,
                data: data.clone(),
            },
        )?;
        files.push(file(one.path, SiteContent::Text(html)));
    }
    let copied = files
        .iter()
        .filter(|file| {
            matches!(&file.content, SiteContent::Hosted(_))
                || matches!(&file.content, SiteContent::Copy(copy) if copy.source == FileRepository::Repository)
        })
        .count() as u32;
    let built = SiteBuilt {
        root: listing.root,
        series: listing
            .series
            .iter()
            .map(|series| {
                (series.title.clone(), series.videos.iter().map(|video| video.id.clone()).collect())
            })
            .collect(),
        videos: videos
            .iter()
            .zip(&paths.videos)
            .map(|(video, video_paths)| BuiltVideo {
                id: video.video.id.clone(),
                title: video.title.clone(),
                description: video.description.clone(),
                chapters: video.chapters.len() as u32,
                // The first view is the player: `<id>/index.html`.
                page: video_paths.views[0].file.trim_end_matches("index.html").to_owned(),
            })
            .collect(),
        hosted: paths.hosted.clone(),
    };
    let code = code.map_or_else(Vec::new, |(_, named)| {
        let NamedCode { provided, files } = named;
        provided
            .into_iter()
            .chain(files.into_iter().flat_map(|(file, map)| [file, map]))
            .map(|one| (one.path, one.text))
            .collect()
    });
    Ok(SiteFiles { files, code, copied, built })
}

/// The files of the code of the repository's bundle that `video` loads: the entry file, the entry file
/// of each lazy part of the video (each module that the module of its `AulaVideo` call imports with
/// `import()`, and the module of each chapter), and each file that they import, again and again.
/// Their places in `code.files`, in order.
fn video_code(code: &SiteCode, video: &PageVideo) -> Vec<usize> {
    let mut parts: Vec<&str> = video.chapters.iter().map(String::as_str).collect();
    for (module, imports) in &code.lazy {
        if *module == video.file {
            parts.extend(imports.iter().map(String::as_str));
        }
    }
    let mut wanted: Vec<&str> = vec![code.entry.as_str()];
    wanted.extend(
        code.files
            .iter()
            .filter(|one| one.module.as_deref().is_some_and(|module| parts.contains(&module)))
            .map(|one| one.path.as_str()),
    );
    let mut kept: Vec<&str> = Vec::new();
    while let Some(path) = wanted.pop() {
        if kept.contains(&path) {
            continue;
        }
        kept.push(path);
        if let Some(one) = code.files.iter().find(|one| one.path == path) {
            wanted.extend(one.imports.iter().map(String::as_str));
        }
    }
    (0..code.files.len()).filter(|at| kept.contains(&code.files[*at].path.as_str())).collect()
}

/// The video `id` of `listing`.
fn listed<'a>(listing: &'a SiteListing, id: &str) -> Option<&'a SiteListedVideo> {
    listing.series.iter().flat_map(|series| &series.videos).find(|video| video.id == id)
}

/// The bundle of a video: the name of its manifest in its folder, and its files.
struct VideoBundle {
    manifest: String,
    files: Vec<SiteFile>,
}

/// The bundle of `video` (`<id>/`): its manifest, the files of the code that it loads (`named`:
/// `code` with its names) and their source maps, and the imported files of its scenes in `media/`.
/// The manifest lists every other file of the folder, and the file of each path that a scene imports.
fn video_bundle(
    video: &PageVideo,
    listing: &SiteListing,
    code: &SiteCode,
    named: &NamedCode,
    options: &SiteFilesOptions,
) -> Result<VideoBundle, Diagnostic> {
    let id = &video.video.id;
    let site_page = |message: String| Diagnostic::error(message).code("site-page");
    let listed =
        listed(listing, id).ok_or_else(|| site_page(format!("the site lists no video {id}")))?;
    let folder = format!("{id}/");
    let outputs = video_code(code, video);
    let mut files: Vec<SiteFile> = Vec::new();
    let mut in_bundle: Vec<ManifestFile> = Vec::new();
    let texts = named.provided.iter().chain(outputs.iter().flat_map(|at| {
        let (file, map) = &named.files[*at];
        [file, map]
    }));
    for one in texts {
        let path = format!("{CODE}{}", one.path);
        files.push(file(format!("{folder}{path}"), SiteContent::Code(one.path.clone())));
        in_bundle.push(ManifestFile { path, sha256: one.sha256.clone(), bytes: one.text.len() });
    }
    let mut imported: Vec<&str> = outputs
        .iter()
        .flat_map(|at| &code.files[*at].inputs)
        .map(String::as_str)
        .filter(|input| is_asset_file(input))
        .collect();
    imported.sort_unstable();
    imported.dedup();
    let mut media: Vec<(&str, String)> = Vec::new();
    for one in imported {
        let (_, bytes) = code
            .media
            .iter()
            .find(|(path, _)| path == one)
            .ok_or_else(|| site_page(format!("the site has no bytes of the file {one}")))?;
        let sha256 = sha256(bytes);
        let path = format!("{MEDIA}{}", with_hash(one, &sha256));
        files.push(file(
            format!("{folder}{path}"),
            SiteContent::Copy(CopyFile {
                source: FileRepository::Repository,
                file: one.to_owned(),
            }),
        ));
        media.push((one, path.clone()));
        in_bundle.push(ManifestFile { path, sha256, bytes: bytes.len() });
    }
    let entry = code
        .files
        .iter()
        .position(|one| one.path == code.entry)
        .map(|at| format!("{CODE}{}", named.files[at].0.path))
        .ok_or_else(|| site_page(format!("the bundle has no entry file {}", code.entry)))?;
    let mut text = manifest_head(video, listed, &entry, options);
    push_manifest_files(&mut text, &media, &in_bundle);
    let manifest = hashed_name(MANIFEST, text.as_bytes());
    files.insert(0, file(format!("{folder}{manifest}"), SiteContent::Text(text)));
    Ok(VideoBundle { manifest, files })
}

/// A file of a video bundle in its manifest: its path from the folder of the bundle, its SHA-256
/// and its size.
struct ManifestFile {
    path: String,
    sha256: String,
    bytes: usize,
}

/// The JSON of the manifest of the bundle of `video` up to its `media`: the format, the version
/// of aula, what a page shows of the video, and its entry file.
fn manifest_head(
    video: &PageVideo,
    listed: &SiteListedVideo,
    entry: &str,
    options: &SiteFilesOptions,
) -> String {
    let mut out = format!("{{\"format\":{BUNDLE_FORMAT},\"aula\":");
    push_string(&mut out, &options.aula);
    out.push_str(",\"id\":");
    push_string(&mut out, &video.video.id);
    out.push_str(",\"title\":");
    push_string(&mut out, &video.title);
    out.push_str(",\"description\":");
    push_option_string(&mut out, listed.description.as_deref());
    out.push_str(",\"language\":");
    push_string(&mut out, video.language.info().id);
    out.push_str(",\"narrator\":");
    push_string(&mut out, &video.narrator);
    out.push_str(",\"preNarrators\":");
    push_strings(&mut out, &video.pre_narrators);
    out.push_str(",\"music\":");
    match &video.music {
        Some((track, seed)) => {
            out.push_str("{\"track\":");
            push_string(&mut out, track);
            out.push_str(",\"seed\":");
            push_string(&mut out, seed);
            out.push('}');
        }
        None => out.push_str("null"),
    }
    out.push_str(",\"views\":");
    push_strings(&mut out, &listed.views);
    out.push_str(&format!(",\"chapters\":{},\"entry\":", listed.chapters));
    push_string(&mut out, entry);
    out
}

/// The end of a manifest: `media`, the file of each path that a scene imports, and `files`.
fn push_manifest_files(out: &mut String, media: &[(&str, String)], files: &[ManifestFile]) {
    out.push_str(",\"media\":{");
    for (index, (imported, path)) in media.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        push_string(out, imported);
        out.push(':');
        push_string(out, path);
    }
    out.push_str("},\"files\":[");
    for (index, ManifestFile { path, sha256, bytes }) in files.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"path\":");
        push_string(out, path);
        out.push_str(&format!(",\"sha256\":\"{sha256}\",\"bytes\":{bytes}}}"));
    }
    out.push_str("]}");
}

/// What the player reads of the manifest of a video bundle, with each path from the folder of the
/// bundle: its entry file, and the file of each path that a scene imports.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BundleRead {
    /// The entry file.
    pub entry: String,
    /// Each path that a scene imports, from the repository, and its file in the bundle.
    pub media: Vec<(String, String)>,
}

/// The manifest `manifest` (the text of an `aula-bundle-<hash>.json`) of the bundle of the video `id`,
/// as a player of the version `aula` reads it. An error when it is not a manifest, when its
/// format is not `BUNDLE_FORMAT`, or when another version of aula made it.
pub fn read_bundle(id: &str, manifest: &str, aula: &str) -> Result<BundleRead, Diagnostic> {
    let remake = format!("make the site again with aula {aula}: run `aula build`");
    let error =
        |message: String| Diagnostic::error(message).code("bundle-version").hint(remake.clone());
    let not_manifest =
        || error(format!("the bundle of the video {id} has no manifest that aula reads"));
    let json: serde_json::Value = serde_json::from_str(manifest).map_err(|_| not_manifest())?;
    let format = json.get("format").and_then(serde_json::Value::as_u64).ok_or_else(not_manifest)?;
    if format != u64::from(BUNDLE_FORMAT) {
        return Err(error(format!(
            "the bundle of the video {id} has the format {format}, and this player reads the format {BUNDLE_FORMAT}"
        )));
    }
    let made = json.get("aula").and_then(serde_json::Value::as_str).ok_or_else(not_manifest)?;
    if made != aula {
        return Err(error(format!(
            "aula {made} made the bundle of the video {id}, and this player is aula {aula}"
        )));
    }
    let path = |value: &serde_json::Value| {
        value.as_str().filter(|path| in_site(path)).map(str::to_owned).ok_or_else(not_manifest)
    };
    let media = json
        .get("media")
        .and_then(serde_json::Value::as_object)
        .ok_or_else(not_manifest)?
        .iter()
        .map(|(imported, file)| Ok((imported.clone(), path(file)?)))
        .collect::<Result<_, Diagnostic>>()?;
    Ok(BundleRead { entry: path(json.get("entry").unwrap_or_default())?, media })
}

/// The scheme of the name by which the code of a bundle imports a package that the player
/// provides: `aula-provide:@beff/aula`.
const PROVIDE: &str = "aula-provide:";

/// The file of a video bundle, in `code/`, that gives the package `package` of the player, before
/// its hash: `aula-provide-beff-aula.js` for `@beff/aula`.
pub fn provided_file(package: &str) -> String {
    format!("aula-provide-{}.js", package.replace('@', "").replace('/', "-"))
}

/// The module that gives the package `package` of the player to the code of a video bundle: it
/// reads the module that the page put at `globalThis[Symbol.for("aula-provide:<package>")]` and
/// exports each name of `exports`. A worker resolves no bare name and reads no import map, so
/// the code imports this file of its own bundle, and the bundle has the same bytes in every place.
pub fn provided_module(package: &str, exports: &[String]) -> String {
    let key = json_string(&format!("{PROVIDE}{package}"));
    let mut names: Vec<&str> = exports.iter().map(String::as_str).collect();
    names.sort_unstable();
    names.dedup();
    let (default, names): (Vec<&str>, Vec<&str>) =
        names.into_iter().partition(|name| *name == "default");
    let mut out = format!(
        "// The package {package}, from the page that plays this bundle.\n\
         const provided = globalThis[Symbol.for({key})];\n\
         if (provided == null) throw new Error({});\n",
        json_string(&format!(
            "the page provides no {package}: the player of aula loads this bundle"
        ))
    );
    if !names.is_empty() {
        out.push_str(&format!("export const {{ {} }} = provided;\n", names.join(", ")));
    }
    if !default.is_empty() {
        out.push_str("export default provided.default;\n");
    }
    out
}

/// `code`, a file of the code of a bundle, with each package that the player provides linked to
/// its module: `player` gives the name of each package and the URL of its module. A package that
/// `player` does not name stays as it is. Neither string has a line break, so the lines of the
/// source map stay where they are.
pub fn link_bundle(code: &str, player: &[(String, String)]) -> String {
    let mut out = code.to_owned();
    for (package, target) in player {
        out = out.replace(&json_string(&format!("{PROVIDE}{package}")), &json_string(target));
    }
    out
}

/// The sections of `llms.txt`: the videos with an article, each linking its article page (of
/// `paths`), under the title of each series in a library, else in one list.
fn llms_sections(listing: &SiteListing, paths: &SitePaths) -> Vec<markdown::LlmsSection> {
    let article = |video: &SiteListedVideo| {
        let at = video.views.iter().position(|view| view == "article")?;
        let pages = &paths.videos.iter().find(|one| one.id == video.id)?.views;
        pages.get(at).map(|page| page.href.clone())
    };
    let series: Vec<(String, Vec<markdown::LlmsVideo>)> = listing
        .series
        .iter()
        .map(|series| {
            let videos = series
                .videos
                .iter()
                .filter_map(|video| {
                    Some(markdown::LlmsVideo {
                        href: article(video)?,
                        title: video.title.clone(),
                        notice: video.notice.clone(),
                    })
                })
                .collect();
            (series.title.clone(), videos)
        })
        .filter(|(_, videos): &(String, Vec<markdown::LlmsVideo>)| !videos.is_empty())
        .collect();
    if listing.root == SiteRoot::Library {
        series
            .into_iter()
            .map(|(heading, videos)| markdown::LlmsSection { heading: Some(heading), videos })
            .collect()
    } else {
        vec![markdown::LlmsSection {
            heading: None,
            videos: series.into_iter().flat_map(|(_, videos)| videos).collect(),
        }]
    }
}

/// `text` as a JSON string.
fn push_string(out: &mut String, text: &str) {
    out.push_str(&serde_json::to_string(text).unwrap_or_default());
}

/// `value` as JSON: its JSON string, or `null`.
fn push_option_string(out: &mut String, value: Option<&str>) {
    match value {
        Some(text) => push_string(out, text),
        None => out.push_str("null"),
    }
}

/// `items` as a JSON array of strings.
fn push_strings(out: &mut String, items: &[String]) {
    out.push('[');
    for (index, item) in items.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        push_string(out, item);
    }
    out.push(']');
}

/// A pinned file as JSON.
fn push_pinned(out: &mut String, file: &PinnedFile) {
    out.push_str("{\"host\":");
    push_string(out, &file.host);
    out.push_str(",\"name\":");
    push_string(out, &file.name);
    out.push_str(&format!(",\"bytes\":{},\"sha256\":", file.bytes));
    push_string(out, &file.sha256);
    out.push('}');
}

/// A page path as JSON.
fn push_page_path(out: &mut String, page: &crate::PagePath) {
    out.push_str("{\"href\":");
    push_string(out, &page.href);
    out.push_str(",\"file\":");
    push_string(out, &page.file);
    out.push_str(",\"root\":");
    push_string(out, &page.root);
    out.push('}');
}

/// The paths of the site as JSON.
fn push_paths(out: &mut String, paths: &SitePaths) {
    out.push_str("{\"series\":[");
    for (index, series) in paths.series.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"id\":");
        push_string(out, &series.id);
        out.push_str(",\"page\":");
        push_page_path(out, &series.page);
        out.push('}');
    }
    out.push_str("],\"videos\":[");
    for (index, video) in paths.videos.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"id\":");
        push_string(out, &video.id);
        out.push_str(",\"views\":[");
        for (at, view) in video.views.iter().enumerate() {
            if at > 0 {
                out.push(',');
            }
            push_page_path(out, view);
        }
        out.push_str("],\"bundle\":");
        push_string(out, &video.bundle);
        out.push_str(",\"manifest\":");
        push_string(out, &video.manifest);
        out.push('}');
    }
    out.push_str("],\"hosted\":[");
    for (index, file) in paths.hosted.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"path\":");
        push_string(out, &file.path);
        out.push_str(",\"url\":");
        push_string(out, &file.url);
        out.push_str(",\"key\":");
        push_string(out, &file.key);
        out.push_str(&format!(",\"bytes\":{},\"sha256\":", file.bytes));
        push_string(out, &file.sha256);
        out.push('}');
    }
    out.push_str("]}");
}

/// The catalog of the engine as JSON.
fn push_catalog(out: &mut String) {
    out.push_str("{\"languages\":[");
    for (index, language) in catalog::languages().iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"language\":");
        push_string(out, language.id);
        out.push_str(",\"tag\":");
        push_string(out, language.tag);
        out.push_str(",\"locales\":");
        let locales: Vec<String> =
            language.locales.iter().map(|locale| (*locale).to_owned()).collect();
        push_strings(out, &locales);
        out.push_str(",\"defaultVoice\":");
        push_string(out, language.default_voice);
        out.push('}');
    }
    out.push_str("],\"voices\":[");
    for (index, voice) in catalog::voices().iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"id\":");
        push_string(out, voice.id);
        out.push_str(",\"provider\":");
        push_string(
            out,
            match voice.provider {
                catalog::Provider::Aula => "aula",
                catalog::Provider::Phonon => "phonon",
            },
        );
        out.push_str(",\"locale\":");
        push_string(out, voice.locale);
        out.push_str(",\"name\":");
        push_string(out, voice.name);
        out.push_str(",\"gender\":");
        push_string(
            out,
            match voice.gender {
                catalog::Gender::Female => "female",
                catalog::Gender::Male => "male",
            },
        );
        out.push_str(",\"description\":");
        push_string(out, voice.description);
        out.push_str(",\"license\":");
        push_string(out, voice.license);
        out.push_str(",\"notice\":");
        match voice.notice() {
            Some(notice) => push_string(out, notice),
            None => out.push_str("null"),
        }
        out.push_str(",\"files\":[");
        for (at, file) in voice.all_files().iter().enumerate() {
            if at > 0 {
                out.push(',');
            }
            push_pinned(out, file);
        }
        out.push_str("]}");
    }
    out.push_str(&format!(
        "],\"sampleRate\":{},\"fps\":{},\"sentenceWords\":{},",
        catalog::SAMPLE_RATE,
        catalog::FPS,
        catalog::SENTENCE_WORDS
    ));
    out.push_str("\"taggers\":[");
    for (index, (language, tagger)) in crate::taggers::taggers().into_iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"language\":");
        push_string(out, language.info().id);
        out.push_str(",\"files\":[");
        for (at, file) in tagger.files().iter().enumerate() {
            if at > 0 {
                out.push(',');
            }
            push_pinned(out, file);
        }
        out.push_str("]}");
    }
    out.push_str("],\"tracks\":[");
    for (index, track) in crate::stems::tracks().iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"id\":");
        push_string(out, track.id);
        out.push_str(",\"instruments\":[");
        for (at, instrument) in track.instruments.iter().enumerate() {
            if at > 0 {
                out.push(',');
            }
            out.push_str("{\"name\":");
            push_string(out, instrument.name);
            out.push_str(",\"takes\":[");
            for (take, file) in instrument.takes.iter().enumerate() {
                if take > 0 {
                    out.push(',');
                }
                push_pinned(out, &pinned_file(file));
            }
            out.push_str("]}");
        }
        out.push_str("]}");
    }
    let mix = aula_stage::music::Mix::DEFAULT;
    let ducks = aula_stage::music::Ducks::DEFAULT;
    out.push_str(&format!(
        "],\"mix\":{{\"underVoiceLu\":{},\"ducksDb\":{{\"pulse\":{},\"piano\":{},\"pad\":{},\"bass\":{}}},\"cardDuckDb\":{},\"holdSeconds\":{},\"duckLeadSeconds\":{},\"releaseDelaySeconds\":{},\"duckReleaseSeconds\":{}}}}}",
        mix.under_voice,
        ducks.pulse,
        ducks.piano,
        ducks.pad,
        ducks.bass,
        mix.card_duck,
        mix.hold,
        mix.duck_lead,
        mix.release_delay,
        mix.duck_release
    ));
}

/// A diagnostic as JSON.
fn push_diagnostic(out: &mut String, diagnostic: &Diagnostic) {
    out.push_str("{\"severity\":");
    push_string(
        out,
        match diagnostic.severity {
            Severity::Error => "error",
            Severity::Warning => "warning",
        },
    );
    if let Some(code) = &diagnostic.code {
        out.push_str(",\"code\":");
        push_string(out, code);
    }
    out.push_str(",\"message\":");
    push_string(out, &diagnostic.message);
    if let Some(location) = &diagnostic.location {
        out.push_str(&format!(
            ",\"location\":{{\"file\":{},\"line\":{},\"col\":{}}}",
            serde_json::to_string(&location.file).unwrap_or_default(),
            location.line,
            location.col
        ));
    }
    if let Some(source) = &diagnostic.source {
        out.push_str(",\"source\":");
        push_string(out, source);
    }
    out.push_str(",\"stack\":[");
    for (index, frame) in diagnostic.stack.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"function\":");
        push_string(out, &frame.function);
        out.push_str(&format!(
            ",\"location\":{{\"file\":{},\"line\":{},\"col\":{}}}}}",
            serde_json::to_string(&frame.location.file).unwrap_or_default(),
            frame.location.line,
            frame.location.col
        ));
    }
    out.push(']');
    if let Some(hint) = &diagnostic.hint {
        out.push_str(",\"hint\":");
        push_string(out, hint);
    }
    out.push_str(",\"related\":[");
    for (index, (label, location)) in diagnostic.related.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"label\":");
        push_string(out, label);
        out.push_str(&format!(
            ",\"location\":{{\"file\":{},\"line\":{},\"col\":{}}}}}",
            serde_json::to_string(&location.file).unwrap_or_default(),
            location.line,
            location.col
        ));
    }
    out.push_str("]}");
}

/// The site list as JSON, with the paths `files` of the other files of the site: a `Right` with the site, or a `Left` with its diagnostics.
fn site_list_json(
    listing: &SiteListing,
    paths: &SitePaths,
    files: &[String],
    options: &SiteFilesOptions,
) -> String {
    let mut out = String::new();
    if !options.diagnostics.is_empty() {
        out.push_str("{\"_tag\":\"Left\",\"left\":[");
        for (index, diagnostic) in options.diagnostics.iter().enumerate() {
            if index > 0 {
                out.push(',');
            }
            push_diagnostic(&mut out, diagnostic);
        }
        out.push_str("]}");
        return out;
    }
    out.push_str("{\"_tag\":\"Right\",\"right\":{\"root\":");
    push_string(&mut out, listing.root.name());
    out.push_str(",\"title\":");
    push_string(&mut out, &listing.title);
    if listing.description_present {
        out.push_str(",\"description\":");
        push_option_string(&mut out, listing.description.as_deref());
    }
    out.push_str(",\"series\":[");
    for (index, series) in listing.series.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"id\":");
        push_string(&mut out, &series.id);
        out.push_str(",\"title\":");
        push_string(&mut out, &series.title);
        if series.description_present {
            out.push_str(",\"description\":");
            push_option_string(&mut out, series.description.as_deref());
        }
        out.push_str(",\"videos\":[");
        for (at, video) in series.videos.iter().enumerate() {
            if at > 0 {
                out.push(',');
            }
            out.push_str("{\"id\":");
            push_string(&mut out, &video.id);
            out.push_str(",\"title\":");
            push_string(&mut out, &video.title);
            out.push_str(",\"description\":");
            push_option_string(&mut out, video.description.as_deref());
            out.push_str(&format!(",\"chapters\":{},\"views\":", video.chapters));
            push_strings(&mut out, &video.views);
            out.push('}');
        }
        out.push_str("]}");
    }
    out.push_str("],\"paths\":");
    push_paths(&mut out, paths);
    out.push_str(",\"catalog\":");
    push_catalog(&mut out);
    out.push_str(",\"files\":");
    push_strings(&mut out, files);
    out.push_str("}}");
    out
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
    let error = |message: &str| {
        Diagnostic::error(message)
            .code("site-bundle")
            .hint("remove the output folder, then run `aula build` again")
    };
    let json: serde_json::Value = serde_json::from_str(bundle)
        .map_err(|_| error("the site list in the output folder is not JSON"))?;
    let files = json
        .pointer("/right/files")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| {
            error("the site list in the output folder does not list its files: an older aula wrote it")
        })?;
    files
        .iter()
        .map(|one| match one.as_str() {
            Some(path) if in_site(path) => Ok(path.to_owned()),
            _ => Err(error(&format!(
                "the site list in the output folder names a file out of it: {one}"
            ))),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A built page: the slots of the template, as the build of the page writes them.
    const PAGE: &str = concat!(
        "<!DOCTYPE html>\n<html lang=\"{{aula:lang}}\">\n  <head>\n",
        "    <script id=\"aula-page\" type=\"application/json\">{{aula:data}}</script>\n",
        "    <script data-aula-host=\"static\">check()</script>\n",
        "    <title>{{aula:title}}</title>\n  </head>\n",
        "  <body><p><span lang=\"en\">Loading aula…</span></p></body>\n</html>\n",
    );

    fn pinned(name: &str, sha256: &str) -> PinnedFile {
        PinnedFile {
            host: "https://host.example/".into(),
            name: name.into(),
            bytes: 3,
            sha256: sha256.into(),
        }
    }

    fn video(id: &str, article: bool) -> SiteSourceVideo {
        SiteSourceVideo {
            id: id.into(),
            title: format!("The {id}"),
            series: "course".into(),
            description: article.then(|| "A dot & a \"line\".".into()),
            chapters: vec![format!("{id}/one.ts")],
            article,
            slides: false,
            notice: None,
            language: NarrationLanguage::En,
            narrator: "aula/george".into(),
            pre_narrators: vec!["aula/george".into()],
            music: article.then(|| ("major-125".into(), "seed".into())),
            file: format!("{id}/index.ts"),
        }
    }

    fn source() -> SiteSource {
        SiteSource {
            root: SiteRoot::Series,
            title: "Course".into(),
            description: None,
            description_present: false,
            language: NarrationLanguage::En,
            series: vec![SiteSourceSeries {
                id: "course".into(),
                title: "Course".into(),
                description: None,
                description_present: false,
            }],
        }
    }

    /// A file of the code of a bundle.
    fn output(path: &str, module: Option<&str>, imports: &[&str], inputs: &[&str]) -> CodeOutput {
        CodeOutput {
            path: path.into(),
            module: module.map(Into::into),
            imports: imports.iter().map(|one| (*one).to_owned()).collect(),
            inputs: inputs.iter().map(|one| (*one).to_owned()).collect(),
            code: imports
                .iter()
                .map(|one| {
                    format!("import \"{}{one}\";\n", "../".repeat(path.matches('/').count()))
                })
                .chain(["import { m } from \"aula-provide:@beff/aula\";\n".to_owned()])
                .collect(),
            map: format!("{{\"sources\":[\"{path}\"]}}"),
        }
    }

    fn options() -> SiteFilesOptions {
        SiteFilesOptions {
            aula: "0.34.0".into(),
            base: None,
            // The entry imports a chunk; each video has one chapter, and the chapter of
            // start-here imports a picture.
            code: Some(SiteCode {
                entry: "index-AAAAAAA1.js".into(),
                files: vec![
                    output("index-AAAAAAA1.js", None, &["chunk-AAAAAAA2.js"], &["index.ts"]),
                    output("chunk-AAAAAAA2.js", None, &[], &["kit.ts"]),
                    output(
                        "a/one-AAAAAAA3.js",
                        Some("start-here/one.ts"),
                        &["chunk-AAAAAAA2.js"],
                        &["start-here/one.ts", "intro/logo.svg"],
                    ),
                    output("next/one-AAAAAAA4.js", Some("next/one.ts"), &[], &["next/one.ts"]),
                ],
                lazy: vec![],
                provided: vec![("@beff/aula".into(), vec!["m".into(), "say".into()])],
                media: vec![("intro/logo.svg".into(), b"<svg/>".to_vec())],
            }),
            bundled: Some(vec!["phonon/maeve".into()]),
            local_assets: true,
            cloud: None,
            host: SiteHost::Static,
            diagnostics: vec![],
        }
    }

    fn page_files() -> Vec<String> {
        vec![
            "index.html".into(),
            "aula-npm/assets/0a1b2c3d/index.js".into(),
            "isolation-0a1b2c3d.js".into(),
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
                8 if out.ends_with('-') && rest[end..].starts_with('.') => "<hash>",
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
                    SiteContent::Code(path) => format!("code {path}"),
                };
                format!("{} | {} | {kind}\n", file.path, file.content_type)
            })
            .collect()
    }

    #[test]
    fn a_site_has_every_voice_but_the_voices_of_aula_cloud() {
        let every = SiteFilesOptions { bundled: None, ..options() };
        let ids: Vec<&str> =
            site_voices(&every, NarrationLanguage::En).iter().map(|voice| voice.id).collect();
        assert_eq!(ids.len(), catalog::voices().len());
        assert!(!ids.contains(&"cloud-aura2/pandora"));
        assert_eq!(ids.first(), Some(&"aula/george"));
    }

    #[test]
    fn an_earlier_bundle_without_files_or_with_a_file_out_of_the_folder_is_an_error() {
        for bundle in [
            "not json",
            r#"{"videos":[{"id":"old"}]}"#,
            r#"{"_tag":"Right","right":{"files":["../x"]}}"#,
            r#"{"_tag":"Right","right":{"files":["/etc/x"]}}"#,
            r#"{"_tag":"Right","right":{"files":["a\\b"]}}"#,
        ] {
            let error = earlier_files(bundle).unwrap_err();
            assert_eq!(error.code.as_deref(), Some("site-bundle"), "{bundle}");
        }
    }

    #[test]
    fn a_provided_module_exports_each_name_of_the_package_from_the_page() {
        assert_eq!(
            provided_module("@beff/aula", &["say".into(), "m".into(), "default".into()]),
            concat!(
                "// The package @beff/aula, from the page that plays this bundle.\n",
                "const provided = globalThis[Symbol.for(\"aula-provide:@beff/aula\")];\n",
                "if (provided == null) throw new Error(\"the page provides no @beff/aula: the player of aula loads this bundle\");\n",
                "export const { m, say } = provided;\n",
                "export default provided.default;\n",
            )
        );
    }

    #[test]
    fn the_built_site_gives_each_video_with_its_page_the_series_and_the_hosted_keys() {
        let videos = [video("start-here", true), video("next", false)];
        let options = SiteFilesOptions {
            local_assets: false,
            host: SiteHost::Cloud("aula-host.json".into()),
            ..options()
        };
        let site = site_files(&videos, Some(&source()), PAGE, &page_files(), &options).unwrap();
        assert!(
            text(&site.files, "index.html")
                .contains("\"host\":{\"kind\":\"cloud\",\"data\":\"aula-host.json\"}}")
        );
        // The site list gives the key of each hosted file: the player finds it on the host by it.
        let list = text(&site.files, list_of(&site.files));
        for file in &site.built.hosted {
            assert!(list.contains(&format!("\"key\":\"{}\"", file.key)), "{list}");
        }
        let built = site.built;
        assert_eq!(built.root, SiteRoot::Series);
        assert_eq!(
            built.series,
            vec![("Course".to_owned(), vec!["start-here".to_owned(), "next".to_owned()])]
        );
        let pages: Vec<(&str, &str, u32)> = built
            .videos
            .iter()
            .map(|one| (one.id.as_str(), one.page.as_str(), one.chapters))
            .collect();
        assert_eq!(pages, vec![("start-here", "start-here/", 1), ("next", "next/", 1)]);
        // Each hosted file by its key on aula's host: the folder of its host and its name. The site bundles only phonon/maeve of the voices.
        let keys: Vec<String> = built.hosted.iter().map(|file| masked(&file.key)).collect();
        assert!(keys.contains(&"aula-ost/stems/major-125-pad-0-<hash>.wav".to_owned()), "{keys:?}");
        assert!(keys.iter().all(|key| !key.starts_with('/') && !key.contains("://")), "{keys:?}");
        for file in &built.hosted {
            assert!(
                file.path == format!("{}/{}", file.sha256, file.key.rsplit('/').next().unwrap()),
                "{file:?}"
            );
        }
    }

    #[test]
    fn the_files_of_a_site_of_two_videos_with_copies_of_the_hosted_files() {
        let videos = [video("start-here", true), video("next", false)];
        let files =
            site_files(&videos, Some(&source()), PAGE, &page_files(), &options()).unwrap().files;
        assert_eq!(
            masked(&listing(&files)),
            concat!(
                "aula-npm/assets/0a1b2c3d/index.js | text/javascript | copy Page aula-npm/assets/0a1b2c3d/index.js\n",
                "isolation-<hash>.js | text/javascript | copy Page isolation-<hash>.js\n",
                "start-here/aula-bundle-<hash>.json | application/json | text\n",
                "start-here/code/aula-provide-beff-aula-<hash>.js | text/javascript | code aula-provide-beff-aula-<hash>.js\n",
                "start-here/code/index-<hash>.js | text/javascript | code index-<hash>.js\n",
                "start-here/code/index.js-<hash>.map | application/json | code index.js-<hash>.map\n",
                "start-here/code/chunk-<hash>.js | text/javascript | code chunk-<hash>.js\n",
                "start-here/code/chunk.js-<hash>.map | application/json | code chunk.js-<hash>.map\n",
                "start-here/code/a/one-<hash>.js | text/javascript | code a/one-<hash>.js\n",
                "start-here/code/a/one.js-<hash>.map | application/json | code a/one.js-<hash>.map\n",
                "start-here/media/intro/logo-<hash>.svg | image/svg+xml | copy Repository intro/logo.svg\n",
                "next/aula-bundle-<hash>.json | application/json | text\n",
                "next/code/aula-provide-beff-aula-<hash>.js | text/javascript | code aula-provide-beff-aula-<hash>.js\n",
                "next/code/index-<hash>.js | text/javascript | code index-<hash>.js\n",
                "next/code/index.js-<hash>.map | application/json | code index.js-<hash>.map\n",
                "next/code/chunk-<hash>.js | text/javascript | code chunk-<hash>.js\n",
                "next/code/chunk.js-<hash>.map | application/json | code chunk.js-<hash>.map\n",
                "next/code/next/one-<hash>.js | text/javascript | code next/one-<hash>.js\n",
                "next/code/next/one.js-<hash>.map | application/json | code next/one.js-<hash>.map\n",
                "llms.txt | text/plain; charset=utf-8 | text\n",
                "aula-cdn/aula-ost/stems/major-125-pulse-0-<hash>.wav | audio/wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-pulse-0-<hash>.wav\n",
                "aula-cdn/aula-models/phonon/6PWnV0Nq4wu7RVBT-<hash>.safetensors | application/octet-stream | hosted <origin>/aula-cdn/aula-models/phonon/6PWnV0Nq4wu7RVBT-<hash>.safetensors\n",
                "aula-cdn/aula-ost/stems/major-125-pad-0-<hash>.wav | audio/wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-pad-0-<hash>.wav\n",
                "aula-cdn/aula-models/phonon/tokenizer-<hash>.json | application/json | hosted <origin>/aula-cdn/aula-models/phonon/tokenizer-<hash>.json\n",
                "aula-cdn/aula-voice/models/aula-voice-george/aula-voice-<hash>.avw | application/octet-stream | hosted <origin>/aula-cdn/aula-voice/models/aula-voice-george/aula-voice-<hash>.avw\n",
                "aula-cdn/aula-ost/stems/major-125-piano-1-<hash>.wav | audio/wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-piano-1-<hash>.wav\n",
                "aula-cdn/aula-models/phonon/model.q8-<hash>.gguf | application/octet-stream | hosted <origin>/aula-cdn/aula-models/phonon/model.q8-<hash>.gguf\n",
                "aula-cdn/aula-models/phonon/config-<hash>.json | application/json | hosted <origin>/aula-cdn/aula-models/phonon/config-<hash>.json\n",
                "aula-cdn/aula-ost/stems/major-125-bass-3-<hash>.wav | audio/wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-bass-3-<hash>.wav\n",
                "site-<hash>.json | application/json | text\n",
                "index.html | text/html; charset=utf-8 | text\n",
                "start-here/index.html | text/html; charset=utf-8 | text\n",
                "start-here/article/index.html | text/html; charset=utf-8 | text\n",
                "next/index.html | text/html; charset=utf-8 | text\n",
            )
        );
        assert_eq!(
            masked(text(&files, "start-here/article/index.html")),
            concat!(
                "<!DOCTYPE html>\n<html data-aula-video lang=\"en\">\n  <head>\n    <base href=\"../../\" />\n",
                "    <script id=\"aula-page\" type=\"application/json\">{\"list\":\"site-<hash>.json\",",
                "\"weights\":{\"url\":\"aula-cdn/aula-voice/models/aula-voice-george/aula-voice-<hash>.avw\",\"host\":\"<origin>/aula-cdn/aula-voice/models/aula-voice-george/\",\"name\":\"aula-voice-<hash>.avw\",\"bytes\":20317840,\"sha256\":\"<sha256>\"},\"language\":\"en\",\"voices\":[\"aula/george\",\"phonon/maeve\"],\"host\":{\"kind\":\"static\",\"version\":\"<sha256>\"}}</script>\n",
                "    <script data-aula-host=\"static\">check()</script>\n",
                "    <title>The start-here</title>\n",
                "    <meta property=\"og:title\" content=\"The start-here\" />\n",
                "    <meta property=\"og:description\" content=\"A dot &amp; a &quot;line&quot;.\" />\n  </head>\n",
                "  <body><p><span lang=\"en\">Loading aula…</span></p></body>\n</html>\n",
            )
        );
        let root = text(&files, "index.html");
        assert!(root.contains("<html lang=\"en\">\n  <head>\n    <script"), "{root}");
        assert!(root.contains("<title>Course</title>\n  </head>"), "{root}");
        assert!(text(&files, "next/index.html").contains("<title>The next</title>"));
        // `llms.txt` links the article page of each video that has one.
        assert_eq!(
            text(&files, "llms.txt"),
            "# Course\n\n- [The start-here](start-here/article/)\n"
        );
    }

    #[test]
    fn each_file_has_the_hash_of_its_bytes_in_its_name_and_names_only_files_of_the_site() {
        let videos = [video("start-here", true), video("next", false)];
        let site = site_files(&videos, Some(&source()), PAGE, &page_files(), &options()).unwrap();
        let bytes = |file: &SiteFile| match &file.content {
            SiteContent::Text(text) => text.clone(),
            SiteContent::Code(path) => {
                site.code.iter().find(|(at, _)| at == path).map(|(_, text)| text.clone()).unwrap()
            }
            SiteContent::Copy(_) => "<svg/>".to_owned(),
            SiteContent::Hosted(_) => String::new(),
        };
        let mut hashed = 0;
        for file in site.files.iter().filter(|file| {
            !file.path.ends_with(".html")
                && !["llms.txt", "isolation-0a1b2c3d.js"].contains(&file.path.as_str())
                && !file.path.starts_with("aula-")
        }) {
            let hash = &sha256(bytes(file).as_bytes())[..8];
            assert!(file.path.contains(&format!("-{hash}.")), "{} {hash}", file.path);
            hashed += 1;
        }
        // The list, two manifests, the package, two files and one chapter with its map for each
        // video, and the picture.
        assert_eq!(hashed, 1 + 2 * (1 + 1 + 6) + 1);
        // The page names the list, the list the manifests, and a manifest its files.
        let list = list_of(&site.files);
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
    fn a_player_reads_a_manifest_of_its_format_and_version_only() {
        let videos = [video("start-here", true)];
        let files =
            site_files(&videos, Some(&source()), PAGE, &page_files(), &options()).unwrap().files;
        let at = files.iter().find(|file| file.path.contains("/aula-bundle-")).unwrap();
        let manifest = text(&files, &at.path);
        assert!(
            manifest.starts_with(concat!(
                "{\"format\":2,\"aula\":\"0.34.0\",\"id\":\"start-here\",\"title\":\"The start-here\",",
                "\"description\":\"A dot & a \\\"line\\\".\",\"language\":\"en\",\"narrator\":\"aula/george\",\"preNarrators\":[\"aula/george\"],",
                "\"music\":{\"track\":\"major-125\",\"seed\":\"seed\"},\"views\":[\"video\",\"article\"],",
                "\"chapters\":1,\"entry\":\"code/index-",
            )),
            "{manifest}"
        );
        let read = read_bundle("a", manifest, "0.34.0").unwrap();
        assert!(files.iter().any(|file| file.path == format!("start-here/{}", read.entry)));
        let logo = hashed_name("media/intro/logo.svg", b"<svg/>");
        assert_eq!(read.media, vec![("intro/logo.svg".to_owned(), logo)]);
        let other = read_bundle("a", manifest, "0.35.0").unwrap_err();
        assert_eq!(other.code.as_deref(), Some("bundle-version"));
        assert_eq!(
            other.message,
            "aula 0.34.0 made the bundle of the video a, and this player is aula 0.35.0"
        );
        let format = read_bundle("a", &manifest.replace("\"format\":2", "\"format\":3"), "0.34.0");
        assert_eq!(
            format.unwrap_err().message,
            "the bundle of the video a has the format 3, and this player reads the format 2"
        );
        assert!(read_bundle("a", "not json", "0.34.0").is_err());
    }

    #[test]
    fn a_linked_file_imports_the_packages_of_the_player_and_keeps_its_lines() {
        let code = "import { m } from \"aula-provide:@beff/aula\";\nimport x from \"aula-provide:@beff/aula-method\";\n";
        let player = [("@beff/aula".to_owned(), "../assets/1/aula.js".to_owned())];
        assert_eq!(
            link_bundle(code, &player),
            "import { m } from \"../assets/1/aula.js\";\nimport x from \"aula-provide:@beff/aula-method\";\n"
        );
    }

    #[test]
    fn a_slot_other_than_the_language_the_title_and_the_data_is_an_error() {
        let videos = [video("a", false)];
        let unknown = PAGE.replace("</body>", "{{aula:splash.loadingAula}}</body>");
        let error =
            site_files(&videos, Some(&source()), &unknown, &page_files(), &options()).unwrap_err();
        assert_eq!(error.code.as_deref(), Some("site-page"));
        assert!(error.message.contains("`{{aula:splash.loadingAula}}`"), "{}", error.message);
    }

    #[test]
    fn a_player_page_fills_every_slot() {
        let page = PlayerPage {
            title: "Finance".into(),
            video: false,
            base: Some("/players/0.34.0/".into()),
            head: String::new(),
            data: PageData {
                list: "/v/k3j9/site.json".into(),
                weights_url: "https://host.example/w".into(),
                weights: pinned("w", "ab"),
                language: NarrationLanguage::En,
                voices: vec!["aula/george".into()],
                host: SiteHost::Static,
            },
        };
        let html = player_page(PAGE, &page).unwrap();
        assert!(!html.contains("{{aula:"), "{html}");
        assert!(html.contains("<base href=\"/players/0.34.0/\" />"), "{html}");
        assert!(html.contains("{\"list\":\"/v/k3j9/site.json\","), "{html}");
    }

    #[test]
    fn only_a_page_of_a_static_host_has_the_version_and_its_script() {
        let script = "<script data-aula-host=\"static\">check()</script>";
        let page = |host: SiteHost| PlayerPage {
            title: "A".into(),
            video: false,
            base: None,
            head: String::new(),
            data: PageData {
                list: "site-1.json".into(),
                weights_url: "w".into(),
                weights: pinned("w", "ab"),
                language: NarrationLanguage::En,
                voices: vec![],
                host,
            },
        };
        assert!(player_page(PAGE, &page(SiteHost::Static)).unwrap().contains(script));
        for host in [SiteHost::Dev, SiteHost::Cloud("aula-host.json".into())] {
            let html = player_page(PAGE, &page(host.clone())).unwrap();
            assert!(!html.contains("check()") && !html.contains("version"), "{html}");
            let old = PAGE.replace(script, "");
            assert_eq!(
                player_page(&old, &page(host)).unwrap_err().code.as_deref(),
                Some("site-page")
            );
        }
    }

    #[test]
    fn the_version_of_a_page_is_of_its_player_and_its_list() {
        let page = |list: &str, title: &str| PlayerPage {
            title: title.into(),
            video: false,
            base: None,
            head: String::new(),
            data: PageData {
                list: list.into(),
                weights_url: "w".into(),
                weights: pinned("w", "ab"),
                language: NarrationLanguage::En,
                voices: vec![],
                host: SiteHost::Static,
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
