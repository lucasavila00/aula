//! The files of a site: the list of every file of `aula site` and `aula web`, with its media type
//! and where its bytes come from, and the HTML of each page. The shell reads the built page, gives
//! it here with what its root says, and writes or serves each file of the list.
//!
//! The built page is a template with slots (`{{aula:<name>}}`), and no text of a language: the
//! language of the page (`<html lang="{{aula:lang}}">`), its title (`<title>{{aula:title}}</title>`),
//! its data (`{{aula:data}}`, the JSON of the page's data element) and each string of the splash
//! (`{{aula:splash.<key>}}`: HTML text, or, in quotes, a string of a script). The splash strings are
//! the shell's (the UI strings of the page, in the language of the root); a slot that they do not
//! fill is an error.

use aula_diagnostic::{Diagnostic, Severity};
use aula_media::is_asset_file;
use aula_stage::markdown;

use crate::catalog::{self, NarrationLanguage, Voice};
use crate::{HostedFile, PinnedFile, SiteOptions, SitePaths, SiteVideo, hosted_file, site_paths};

/// Where a copied file comes from: a file of the built page, or a file of the root (an imported
/// file of a scene).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FileRoot {
    /// A file of the built page, as `page_files` names it.
    Page,
    /// A file of the root's bundle, as `SiteFilesOptions::inputs` names it.
    Root,
}

/// A file of a site that is a copy of a file of the page or of the root.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CopyFile {
    /// The page or the root.
    pub source: FileRoot,
    /// Its path there.
    pub file: String,
}

/// A file of the code of the root's bundle: its path in the bundle, and the module of each
/// package that the player provides, for `link_bundle`: a file of the same video bundle, so the
/// bundle has the same bytes in every place.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CodeFile {
    /// The path of the file in the bundle.
    pub path: String,
    /// The name of each provided package, and the path of its module from the file.
    pub links: Vec<(String, String)>,
}

/// The manifest of a video bundle (`aula-bundle.json`) before the shell reads the bytes of its
/// files: its fields, and the path of each file from the folder of the bundle.
/// `bundle_manifest` adds the SHA-256 and the size of each file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ManifestFile {
    /// The JSON of the manifest up to its `files`: an object that is not closed.
    pub head: String,
    /// The path of each file of the bundle, from its folder.
    pub files: Vec<String>,
}

/// A file that the shell makes from the root's bundle.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BundleFile {
    /// A file of the code.
    Code(CodeFile),
    /// The source map of the file of the code at this path in the bundle.
    SourceMap(String),
    /// The manifest of a video bundle.
    Manifest(ManifestFile),
}

/// Where the bytes of a file of a site come from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SiteContent {
    /// This text: a page, the site list or `llms.txt`.
    Text(String),
    /// A copy of a file of the page or of the root.
    Copy(CopyFile),
    /// A copy of a hosted file, read from its host (through the asset cache).
    Hosted(HostedFile),
    /// A file that the shell makes.
    Bundle(BundleFile),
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

/// What the entry module of a root exports.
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
    /// What the root exports.
    pub root: SiteRoot,
    /// The title of the root.
    pub title: String,
    /// The description of the root, when it has one.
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
    /// The label of each view, in the order of `SiteVideo::views`, in the language of the video.
    pub labels: Vec<String>,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// The voice that its theme recommends.
    pub narrator: String,
    /// The track and the seed of its music, when it has music.
    pub music: Option<(String, String)>,
    /// The hosted files of its music: the stems of its bed.
    pub stems: Vec<PinnedFile>,
    /// The module of its `AulaVideo` call, from the root.
    pub file: String,
    /// The module of each of its chapters, from the root.
    pub chapters: Vec<String>,
}

/// The labels of the views of a video, in its language.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteViewLabels {
    /// The label of the player view.
    pub video: String,
    /// The label of the article view.
    pub article: String,
    /// The label of the slides view.
    pub slides: String,
}

/// A video of a root, as the shell reads it, for `site_files`: its id, title, series, first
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
    /// The module of each of its chapters, from the root.
    pub chapters: Vec<String>,
    /// True when its theme shows its article page.
    pub article: bool,
    /// True when its theme shows its slides page.
    pub slides: bool,
    /// The notice of its theme, when it has one.
    pub notice: Option<String>,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// The voice that its theme recommends.
    pub narrator: String,
    /// The track and the seed of its music, when it has music.
    pub music: Option<(String, String)>,
    /// The module of its `AulaVideo` call, from the root.
    pub file: String,
    /// The labels of its views, in its language.
    pub labels: SiteViewLabels,
}

/// A series of the root of a site, for `site_files`.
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

/// What the root of a site is, for `site_files`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteSource {
    /// What the root exports.
    pub root: SiteRoot,
    /// The title of the root.
    pub title: String,
    /// The description of the root, when it has one.
    pub description: Option<String>,
    /// True when the JSON has a `description` key (a null, not an absent field).
    pub description_present: bool,
    /// The language of the root's `aula.json`.
    pub language: NarrationLanguage,
    /// The series of the root, in order.
    pub series: Vec<SiteSourceSeries>,
}

/// A file of the code of the root's bundle.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CodeOutput {
    /// Its path in the bundle.
    pub path: String,
    /// The module of the root whose `import()` it is the entry of; none for the entry file and
    /// for a chunk of shared code.
    pub module: Option<String>,
    /// The files of the bundle that it imports with an `import` statement.
    pub imports: Vec<String>,
    /// The modules of the root in it: an imported file of a scene is one.
    pub inputs: Vec<String>,
}

/// The code of the root's bundle: its entry file, each of its files, and the modules that each
/// module of the root imports with `import()`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteCode {
    /// The entry file.
    pub entry: String,
    /// Each file.
    pub files: Vec<CodeOutput>,
    /// Each module of the root and the modules that it imports with `import()`.
    pub lazy: Vec<(String, Vec<String>)>,
    /// Each package that the player provides, and the names that it exports.
    pub provided: Vec<(String, Vec<String>)>,
}

/// What a site is made with besides its videos and its page.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteFilesOptions {
    /// The version of aula that makes the site: each video bundle names it.
    pub aula: String,
    /// The splash strings in the language of the root, by key.
    pub splash: Vec<(String, String)>,
    /// The base path of the site; none: each page has its own.
    pub base: Option<String>,
    /// The code of the root (none: a site of diagnostics).
    pub code: Option<SiteCode>,
    /// The voices of `bundle.voices` of `aula.json` (`--copy-assets`); none: every voice.
    pub bundled: Option<Vec<String>>,
    /// True when the page loads the hosted files from the site, which has copies of them.
    pub local_assets: bool,
    /// The diagnostics of a site that has them: the site list carries them.
    pub diagnostics: Vec<Diagnostic>,
}

/// The files of a site, and how many of them are copies: its media files and its hosted files.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteFiles {
    /// Every file of the site, in order.
    pub files: Vec<SiteFile>,
    /// The number of files that are copies of a file of the root or of a host.
    pub copied: u32,
}

/// The folder of the code in a video bundle.
const CODE: &str = "code/";
/// The folder of the media files in a video bundle.
const MEDIA: &str = "media/";
/// The manifest of a video bundle, in its folder.
pub const MANIFEST: &str = "aula-bundle.json";
/// The manifest of a player, next to its `index.html`.
pub const PLAYER_MANIFEST: &str = "aula-player.json";
/// The version of the format of a video bundle: the player refuses another.
pub const BUNDLE_FORMAT: u32 = 1;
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
/// The start of a slot.
const SLOT: &str = "{{aula:";
/// The slots that each page fills: its language and its title.
const FILLED_PER_PAGE: [&str; 2] = ["{{aula:lang}}", "{{aula:title}}"];
/// The start of a slot of a splash string.
const SPLASH_SLOT: &str = "{{aula:splash.";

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

/// The id of the page's build: the folder of its entry chunk, `assets/<id>/index.js`.
fn build_id(page_files: &[String]) -> Result<String, Diagnostic> {
    page_files
        .iter()
        .find_map(|file| {
            let id = file.strip_prefix("assets/")?.strip_suffix("/index.js")?;
            (!id.is_empty() && !id.contains('/')).then(|| id.to_owned())
        })
        .ok_or_else(|| page_error("the site page has no entry chunk"))
}

/// `page` with each splash slot filled with its string of `splash`: in quotes, as a JSON string
/// (a string of a script); else as HTML text.
fn fill_splash(page: &str, splash: &[(String, String)]) -> Result<String, Diagnostic> {
    let mut out = String::with_capacity(page.len());
    let mut rest = page;
    while let Some(at) = rest.find(SPLASH_SLOT) {
        out.push_str(&rest[..at]);
        let after = &rest[at + SPLASH_SLOT.len()..];
        let end =
            after.find("}}").ok_or_else(|| page_error("the site page has a slot with no end"))?;
        let key = &after[..end];
        let text =
            splash.iter().find(|(name, _)| name == key).map(|(_, text)| text).ok_or_else(|| {
                page_error(format!(
                    "the site page has the splash string `{key}`, and no string fills it"
                ))
            })?;
        rest = &after[end + 2..];
        if out.ends_with('"') && rest.starts_with('"') {
            out.pop();
            out.push_str(&json_string(text));
            rest = &rest[1..];
        } else {
            out.push_str(&escape_html(text));
        }
    }
    out.push_str(rest);
    Ok(out)
}

/// The built page with its splash and its data filled, ready for each page of the site
/// (`Template::page`).
struct Template(String);

impl Template {
    /// `page` in `language`, with the splash strings `splash` and the page data `data`.
    fn new(page: &str, splash: &[(String, String)], data: &str) -> Result<Template, Diagnostic> {
        for slot in [HTML_SLOT, TITLE_SLOT, DATA_SLOT, HEAD] {
            if !page.contains(slot) {
                return Err(page_error(format!("the site page has no `{slot}`")));
            }
        }
        let filled = fill_splash(page, splash)?.replacen(DATA_SLOT, data, 1);
        let unknown = filled
            .match_indices(SLOT)
            .map(|(at, _)| &filled[at..])
            .find(|slot| !FILLED_PER_PAGE.iter().any(|known| slot.starts_with(known)));
        if let Some(slot) = unknown {
            let name = slot.split("}}").next().unwrap_or(slot);
            return Err(page_error(format!(
                "the site page has the slot `{name}}}}}`, which aula does not fill"
            )));
        }
        Ok(Template(filled))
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

/// The voices of a site, in the order of the registry ([`catalog::voices`]): the first
/// (`aula/aula`, the voice of every site, whose file in the language of the root is the weight
/// file of the page), and each voice of `bundled` (every voice with no `bundled`).
fn site_voices(options: &SiteFilesOptions) -> Vec<&'static Voice> {
    catalog::voices()
        .iter()
        .enumerate()
        .filter(|(at, voice)| {
            *at == 0
                || options
                    .bundled
                    .as_ref()
                    .is_none_or(|bundled| bundled.iter().any(|id| id == voice.id))
        })
        .map(|(_, voice)| voice)
        .collect()
}

/// The hosted files of a site with `videos`, sorted by SHA-256, each one time: the weight file of
/// the first voice in the language of the root, the files of each voice of the site in the
/// language of each video, the files of the tagger of the language of each video, and the stems
/// of each video. A voice that a video recommends and that the site does not bundle is an error.
fn hosted_files(
    videos: &[PageVideo],
    options: &SiteFilesOptions,
    language: NarrationLanguage,
) -> Result<(Vec<PinnedFile>, PinnedFile), Diagnostic> {
    let in_site = site_voices(options);
    for video in videos {
        if in_site.iter().any(|one| one.id == video.narrator) {
            continue;
        }
        return Err(Diagnostic::error(format!(
            "video \"{}\" recommends \"{}\", but --copy-assets bundles only the voices in bundle.voices of aula.json, and \"{}\" is not there",
            video.video.id, video.narrator, video.narrator
        ))
        .code("wrong-argument")
        .hint(format!("add \"{}\" to bundle.voices of aula.json", video.narrator)));
    }
    let weights = language.info().aula_voice.file();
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
}

/// The JSON of `data`, for the page's data element.
fn page_data(data: &PageData) -> String {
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
    out.push_str(&format!(",\"voices\":[{}]}}", list.join(",")));
    out
}

/// The version of the format of a player (`aula-player.json` of `@beff/aula-player`): aula
/// writes pages only for a player of this format.
pub const PLAYER_FORMAT: u32 = 1;

/// The text of `aula-player.json`, the manifest of the player of the version `aula`: the build of
/// the page writes it next to `index.html`. `hosted` gives, by the tag of each language, the URL,
/// the name and the SHA-256 of each hosted file that a root in it loads
/// ([`crate::catalog::hosted_files`]): a host that runs the CLI copies them.
pub fn player_manifest(aula: &str) -> String {
    let mut out = format!("{{\"format\":{PLAYER_FORMAT},\"aula\":");
    push_string(&mut out, aula);
    out.push_str(",\"hosted\":{");
    for (index, language) in crate::catalog::languages().iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        push_string(&mut out, language.tag);
        out.push_str(":[");
        for (at, file) in crate::catalog::hosted_files(language.language).iter().enumerate() {
            if at > 0 {
                out.push(',');
            }
            out.push_str("{\"url\":");
            push_string(&mut out, &crate::hosted_file(file).url);
            out.push_str(",\"name\":");
            push_string(&mut out, &file.name);
            out.push_str(",\"sha256\":");
            push_string(&mut out, &file.sha256);
            out.push('}');
        }
        out.push(']');
    }
    out.push_str("}}");
    out
}

/// An error when `player` (the text of an `aula-player.json`) is not the manifest of a player of
/// `PLAYER_FORMAT`.
fn check_player(player: &str) -> Result<(), Diagnostic> {
    let error = |message: String| {
        Diagnostic::error(message)
            .code("player-format")
            .hint("use the @beff/aula-player of the same version as aula")
    };
    let not_manifest = || error("the player has no aula-player.json that aula reads".to_owned());
    let json: serde_json::Value = serde_json::from_str(player).map_err(|_| not_manifest())?;
    let format = json.get("format").and_then(serde_json::Value::as_u64).ok_or_else(not_manifest)?;
    if format != u64::from(PLAYER_FORMAT) {
        return Err(error(format!(
            "the player has the format {format}, and aula writes pages for the format {PLAYER_FORMAT}"
        )));
    }
    json.get("aula").and_then(serde_json::Value::as_str).ok_or_else(not_manifest)?;
    Ok(())
}

/// A page of a player: its title, whether it plays a video, its base (none: no `<base href>`),
/// the tags of its head after the title, the splash strings in its language (by their keys) and
/// its data.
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
    /// The splash strings in the language of the page, by key.
    pub splash: Vec<(String, String)>,
    /// The data of the page.
    pub data: PageData,
}

/// The HTML of `page`: the template `template` (the `index.html` of a player, with its slots
/// `{{aula:<name>}}`) with every slot filled. `aula site`, `aula web` and a host of players write
/// each page with it. An error when `player` (the player's `aula-player.json`) is not of
/// `PLAYER_FORMAT`, when the template is not one of this version, or when a splash string is
/// missing.
pub fn player_page(player: &str, template: &str, page: &PlayerPage) -> Result<String, Diagnostic> {
    check_player(player)?;
    let template = Template::new(template, &page.splash, &page_data(&page.data))?;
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

/// A view of a video that its theme shows, with its name in the listing, the path of its page
/// below the folder of the video and its label in the language of the video.
struct SiteView<'a> {
    name: &'static str,
    path: &'static str,
    label: &'a str,
}

/// The views that the theme of `video` shows, in the order of `VIEWS`: the player, the article
/// and the slides.
fn views_of(video: &SiteSourceVideo) -> Vec<SiteView<'_>> {
    let mut views = vec![SiteView { name: "video", path: "", label: &video.labels.video }];
    if video.article {
        views.push(SiteView { name: "article", path: "article/", label: &video.labels.article });
    }
    if video.slides {
        views.push(SiteView { name: "slides", path: "slides/", label: &video.labels.slides });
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
            instrument.takes.get(pick as usize).map(|file| file.file()).ok_or_else(|| {
                error(format!("the music library has no take of {} in {track_id}", instrument.name))
            })
        })
        .collect()
}

/// The site listing of `projects` under `source`: the series of the root that have a listed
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

/// The video of a site made from the raw `project` of its root.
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
        },
        title: project.title.clone(),
        description: project.description.clone(),
        labels: views.iter().map(|view| view.label.to_owned()).collect(),
        language: project.language,
        narrator: project.narrator.clone(),
        music: project.music.clone(),
        stems,
        file: project.file.clone(),
        chapters: project.chapters.clone(),
    })
}

/// The files of the site of `projects`, with the built page `page` (its `index.html`) whose files
/// are `page_files` (paths from its folder): each file of the page, the root page, the site list,
/// the page of each series and of each view of each video, the bundle of each video (its
/// manifest, its code and its media files), `llms.txt` and, with
/// `local_assets`, the copies of the hosted files. `source` is what the root gives the site:
/// none for a site of diagnostics. `player` is the page's `aula-player.json`. An error when the
/// player is not of `PLAYER_FORMAT`, when the page is not a template of this version, when a
/// splash string is missing, when `--base` does not start and end with `/`, or when a video
/// needs a voice that the site does not bundle. With no videos and no diagnostics, the site has
/// no files.
pub fn site_files(
    projects: &[SiteSourceVideo],
    source: Option<&SiteSource>,
    page: &str,
    player: &str,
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
    let build = build_id(page_files)?;
    let diagnostics = !options.diagnostics.is_empty();
    if !diagnostics && projects.is_empty() && source.is_some() {
        return Ok(SiteFiles { files: Vec::new(), copied: 0 });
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
    let site_videos: Vec<SiteVideo> = videos.iter().map(|video| video.video.clone()).collect();
    let page_series: &[SiteListedSeries] =
        if listing.root == SiteRoot::Library { &listing.series } else { &[] };
    let paths = site_paths(
        &site_videos,
        &SiteOptions {
            build: build.clone(),
            series: page_series.iter().map(|series| series.id.clone()).collect(),
            hosted: hosted.clone(),
            local_assets: options.local_assets,
        },
    );
    // The weight file where the page loads it from: `hosted` has it, in the order of `paths.hosted`.
    let url = hosted
        .iter()
        .zip(&paths.hosted)
        .find(|(file, _)| file.sha256 == weights.sha256)
        .map_or("", |(_, at)| at.url.as_str());
    // The voices of the dialog of the voices: the voices of the site that speak its language.
    let voices = site_voices(options)
        .into_iter()
        .filter(|voice| voice.speaks(language))
        .map(|voice| voice.id.to_owned())
        .collect();
    let data = PageData {
        list: paths.list.clone(),
        weights_url: url.to_owned(),
        weights,
        language,
        voices,
    };
    let base = options.base.as_deref();
    let html = |title: &str, video: bool, base: Option<&str>, head: &str| {
        player_page(
            player,
            page,
            &PlayerPage {
                title: title.to_owned(),
                video,
                base: base.map(str::to_owned),
                head: head.to_owned(),
                splash: options.splash.clone(),
                data: data.clone(),
            },
        )
    };

    let mut files: Vec<SiteFile> = page_files
        .iter()
        .filter(|one| *one != "index.html" && *one != PLAYER_MANIFEST)
        .map(|one| {
            file(
                one.as_str(),
                SiteContent::Copy(CopyFile { source: FileRoot::Page, file: one.clone() }),
            )
        })
        .collect();
    files.push(file(
        "index.html",
        SiteContent::Text(html(&listing.title, listing.root == SiteRoot::Video, base, "")?),
    ));
    let list_at = files.len();
    files.push(file(paths.list.as_str(), SiteContent::Text(String::new())));
    for (series, series_paths) in page_series.iter().zip(&paths.series) {
        let page = &series_paths.page;
        files.push(file(
            page.file.as_str(),
            SiteContent::Text(html(&series.title, false, Some(base.unwrap_or(&page.root)), "")?),
        ));
    }
    for (video, video_paths) in videos.iter().zip(&paths.videos) {
        for ((view, view_page), label) in
            video.video.views.iter().zip(&video_paths.views).zip(&video.labels)
        {
            let root = base.unwrap_or(&view_page.root);
            let title = if view.is_empty() {
                video.title.clone()
            } else {
                format!("{} · {label}", video.title)
            };
            let head = video_head(&title, video.description.as_deref());
            files.push(file(
                view_page.file.as_str(),
                SiteContent::Text(html(&title, true, Some(root), &head)?),
            ));
        }
        if let Some(code) = &options.code {
            files.extend(video_bundle(video, &listing, code, options)?);
        }
    }
    let sections = llms_sections(&listing, &paths);
    if sections.iter().any(|section| !section.videos.is_empty()) {
        files.push(file(
            "llms.txt",
            SiteContent::Text(markdown::llms_txt(&listing.title, &sections)),
        ));
    }
    if options.local_assets {
        for (local, pinned) in paths.hosted.iter().zip(&hosted) {
            files.push(file(local.url.as_str(), SiteContent::Hosted(hosted_file(pinned))));
        }
    }
    let every: Vec<String> = files.iter().map(|one| one.path.clone()).collect();
    let json = site_list_json(&listing, &paths, &every, options);
    if let SiteContent::Text(text) = &mut files[list_at].content {
        *text = json;
    }
    let copied = files
        .iter()
        .filter(|file| {
            matches!(&file.content, SiteContent::Hosted(_))
                || matches!(&file.content, SiteContent::Copy(copy) if copy.source == FileRoot::Root)
        })
        .count() as u32;
    Ok(SiteFiles { files, copied })
}

/// The files of the code of the root's bundle that `video` loads: the entry file, the entry file
/// of each lazy part of the video (each module that the module of its `AulaVideo` call imports with
/// `import()`, and the module of each chapter), and each file that they import, again and again.
/// In the order of `code.files`.
fn video_code<'a>(code: &'a SiteCode, video: &PageVideo) -> Vec<&'a CodeOutput> {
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
    code.files.iter().filter(|one| kept.contains(&one.path.as_str())).collect()
}

/// The video `id` of `listing`.
fn listed<'a>(listing: &'a SiteListing, id: &str) -> Option<&'a SiteListedVideo> {
    listing.series.iter().flat_map(|series| &series.videos).find(|video| video.id == id)
}

/// The bundle of `video` (`<id>/`): its manifest, the files of the code that it loads, linked to
/// the page's build `build`, and their source maps, and the imported files of its scenes in
/// `media/`. The manifest lists every other file of the folder.
fn video_bundle(
    video: &PageVideo,
    listing: &SiteListing,
    code: &SiteCode,
    options: &SiteFilesOptions,
) -> Result<Vec<SiteFile>, Diagnostic> {
    let id = &video.video.id;
    let listed = listed(listing, id).ok_or_else(|| {
        Diagnostic::error(format!("the site lists no video {id}")).code("site-page")
    })?;
    let folder = format!("{id}/");
    let outputs = video_code(code, video);
    let mut media: Vec<&str> = outputs
        .iter()
        .flat_map(|one| &one.inputs)
        .map(String::as_str)
        .filter(|input| is_asset_file(input))
        .collect();
    media.sort_unstable();
    media.dedup();
    let mut files: Vec<SiteFile> = Vec::new();
    for (package, exports) in &code.provided {
        files.push(file(
            format!("{folder}{CODE}{}", provided_file(package)),
            SiteContent::Text(provided_module(package, exports)),
        ));
    }
    for one in &outputs {
        let path = &one.path;
        let up = match path.matches('/').count() {
            0 => "./".to_owned(),
            depth => "../".repeat(depth),
        };
        let links = code
            .provided
            .iter()
            .map(|(package, _)| (package.clone(), format!("{up}{}", provided_file(package))))
            .collect();
        files.push(file(
            format!("{folder}{CODE}{path}"),
            SiteContent::Bundle(BundleFile::Code(CodeFile { path: path.clone(), links })),
        ));
        files.push(file(
            format!("{folder}{CODE}{path}.map"),
            SiteContent::Bundle(BundleFile::SourceMap(path.clone())),
        ));
    }
    for one in &media {
        files.push(file(
            format!("{folder}{MEDIA}{one}"),
            SiteContent::Copy(CopyFile { source: FileRoot::Root, file: (*one).to_owned() }),
        ));
    }
    let in_bundle: Vec<String> =
        files.iter().map(|one| one.path[folder.len()..].to_owned()).collect();
    let head = manifest_head(video, listed, &format!("{CODE}{}", code.entry), options);
    files.insert(
        0,
        file(
            format!("{folder}{MANIFEST}"),
            SiteContent::Bundle(BundleFile::Manifest(ManifestFile { head, files: in_bundle })),
        ),
    );
    Ok(files)
}

/// The JSON of the manifest of the bundle of `video` up to its `files`: the format, the version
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

/// What the player reads of the manifest of a video bundle: the path of its entry file and of
/// each of its files, from the folder of the bundle.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BundleRead {
    /// The entry file.
    pub entry: String,
    /// Each file.
    pub files: Vec<String>,
}

/// The manifest `manifest` (the text of an `aula-bundle.json`) of the bundle of the video `id`,
/// as a player of the version `aula` reads it. An error when it is not a manifest, when its
/// format is not `BUNDLE_FORMAT`, or when another version of aula made it.
pub fn read_bundle(id: &str, manifest: &str, aula: &str) -> Result<BundleRead, Diagnostic> {
    let remake = format!("make the site again with aula {aula}: run `aula site`");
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
    let entry = json.get("entry").and_then(serde_json::Value::as_str).ok_or_else(not_manifest)?;
    let files = json
        .get("files")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(not_manifest)?
        .iter()
        .map(|file| {
            file.get("path")
                .and_then(serde_json::Value::as_str)
                .filter(|path| in_site(path))
                .map(str::to_owned)
                .ok_or_else(not_manifest)
        })
        .collect::<Result<Vec<String>, Diagnostic>>()?;
    if !files.iter().any(|file| file == entry) {
        return Err(not_manifest());
    }
    Ok(BundleRead { entry: entry.to_owned(), files })
}

/// The scheme of the name by which the code of a bundle imports a package that the player
/// provides: `aula-provide:@beff/aula`.
const PROVIDE: &str = "aula-provide:";

/// The file of a video bundle, in `code/`, that gives the package `package` of the player:
/// `aula-provide-beff-aula.js` for `@beff/aula`.
fn provided_file(package: &str) -> String {
    format!("aula-provide-{}.js", package.replace('@', "").replace('/', "-"))
}

/// The module that gives the package `package` of the player to the code of a video bundle: it
/// reads the module that the page put at `globalThis[Symbol.for("aula-provide:<package>")]` and
/// exports each name of `exports`. A worker resolves no bare name and reads no import map, so
/// the code imports this file of its own bundle, and the bundle has the same bytes in every place.
fn provided_module(package: &str, exports: &[String]) -> String {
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

/// The text of `aula-bundle.json`: the manifest `head` with each file of `files` (its path from
/// the folder of the bundle and its bytes), its SHA-256 and its size.
pub fn bundle_manifest(head: &str, files: &[(String, Vec<u8>)]) -> String {
    use sha2::{Digest, Sha256};
    let mut out = format!("{head},\"files\":[");
    for (index, (path, bytes)) in files.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        let sha256: String =
            Sha256::digest(bytes).iter().map(|byte| format!("{byte:02x}")).collect();
        out.push_str("{\"path\":");
        push_string(&mut out, path);
        out.push_str(",\"sha256\":");
        push_string(&mut out, &sha256);
        out.push_str(&format!(",\"bytes\":{}}}", bytes.len()));
    }
    out.push_str("]}");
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
    out.push_str("{\"list\":");
    push_string(out, &paths.list);
    out.push_str(",\"series\":[");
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
        out.push_str(",\"aulaVoice\":");
        push_pinned(out, &language.aula_voice.file());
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
        "],\"sampleRate\":{},\"fps\":{},\"sentenceWords\":{},\"defaultVoice\":",
        catalog::SAMPLE_RATE,
        catalog::FPS,
        catalog::SENTENCE_WORDS
    ));
    push_string(out, catalog::default_voice());
    out.push_str(",\"taggers\":[");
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
                push_pinned(out, &file.file());
            }
            out.push_str("]}");
        }
        out.push_str("]}");
    }
    let mix = aula_stage::music::Mix::DEFAULT;
    let ducks = aula_stage::music::Ducks::DEFAULT;
    out.push_str(&format!(
        "],\"mix\":{{\"levelDb\":{},\"ducksDb\":{{\"pulse\":{},\"piano\":{},\"pad\":{},\"bass\":{}}},\"cardDuckDb\":{},\"holdSeconds\":{},\"duckLeadSeconds\":{},\"releaseDelaySeconds\":{},\"duckReleaseSeconds\":{}}}}}",
        mix.level,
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

/// The site list as JSON: a `Right` with the site, or a `Left` with its diagnostics.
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

/// The files that an earlier `aula site` wrote in a folder, read from its site list `bundle` (the
/// text of its `site-<build>.json`): the path of each, from the folder, the site list too. The
/// shell removes them before it writes the new site. An error when `bundle` is not the site list
/// of a site of this version, or names a file out of the folder.
pub fn earlier_files(bundle: &str) -> Result<Vec<String>, Diagnostic> {
    let error = |message: &str| {
        Diagnostic::error(message)
            .code("site-bundle")
            .hint("remove the output folder, then run `aula site` again")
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
        "    <script>var e=\"{{aula:splash.isolationError}}\";</script>\n",
        "    <title>{{aula:title}}</title>\n  </head>\n",
        "  <body><p>{{aula:splash.loadingAula}}</p></body>\n</html>\n",
    );
    /// The manifest of the built page.
    const PLAYER: &str = "{\"format\":1,\"aula\":\"0.34.0\"}";

    fn pinned(name: &str, sha256: &str) -> PinnedFile {
        PinnedFile {
            host: "https://host.example/".into(),
            name: name.into(),
            bytes: 3,
            sha256: sha256.into(),
        }
    }

    fn splash(language: &str) -> Vec<(String, String)> {
        let (loading, isolation) = match language {
            "pt-BR" => ("Carregando o aula…", "Esta página não está \"isolada\"."),
            _ => ("Loading aula…", "This page is not \"isolated\"."),
        };
        vec![("loadingAula".into(), loading.into()), ("isolationError".into(), isolation.into())]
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
            narrator: "aula/aula".into(),
            music: article.then(|| ("major-125".into(), "seed".into())),
            file: format!("{id}/index.ts"),
            labels: SiteViewLabels {
                video: "Video".into(),
                article: "Article".into(),
                slides: "Slides".into(),
            },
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
        }
    }

    fn options() -> SiteFilesOptions {
        SiteFilesOptions {
            aula: "0.34.0".into(),
            splash: splash("en"),
            base: None,
            // The entry imports a chunk; each video has one chapter, and the chapter of
            // start-here imports a picture.
            code: Some(SiteCode {
                entry: "index-1.js".into(),
                files: vec![
                    output("index-1.js", None, &["chunk-2.js"], &["index.ts"]),
                    output("chunk-2.js", None, &[], &["kit.ts"]),
                    output(
                        "a/one-3.js",
                        Some("start-here/one.ts"),
                        &["chunk-2.js"],
                        &["start-here/one.ts", "intro/logo.svg"],
                    ),
                    output("next/one-4.js", Some("next/one.ts"), &[], &["next/one.ts"]),
                ],
                lazy: vec![],
                provided: vec![("@beff/aula".into(), vec!["m".into(), "say".into()])],
            }),
            bundled: Some(vec!["phonon/maeve".into()]),
            local_assets: true,
            diagnostics: vec![],
        }
    }

    fn page_files() -> Vec<String> {
        vec!["index.html".into(), "assets/0a1b2c3d/index.js".into(), "isolation.js".into()]
    }

    fn text<'a>(files: &'a [SiteFile], path: &str) -> &'a str {
        match files.iter().find(|file| file.path == path).map(|file| &file.content) {
            Some(SiteContent::Text(text)) => text,
            other => panic!("no page at {path}: {other:?}"),
        }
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
                    SiteContent::Bundle(BundleFile::Code(code)) => {
                        let links: Vec<String> =
                            code.links.iter().map(|(name, to)| format!("{name}={to}")).collect();
                        format!("code {} {}", code.path, links.join(" "))
                    }
                    SiteContent::Bundle(BundleFile::SourceMap(path)) => {
                        format!("source map {path}")
                    }
                    SiteContent::Bundle(BundleFile::Manifest(manifest)) => {
                        format!("manifest {}", manifest.files.join(" "))
                    }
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
    fn the_files_of_a_site_of_two_videos_with_copies_of_the_hosted_files() {
        let videos = [video("start-here", true), video("next", false)];
        let files = site_files(&videos, Some(&source()), PAGE, PLAYER, &page_files(), &options())
            .unwrap()
            .files;
        assert_eq!(
            listing(&files),
            concat!(
                "assets/0a1b2c3d/index.js | text/javascript | copy Page assets/0a1b2c3d/index.js\n",
                "isolation.js | text/javascript | copy Page isolation.js\n",
                "index.html | text/html; charset=utf-8 | text\n",
                "site-0a1b2c3d.json | application/json | text\n",
                "start-here/index.html | text/html; charset=utf-8 | text\n",
                "start-here/article/index.html | text/html; charset=utf-8 | text\n",
                "start-here/aula-bundle.json | application/json | manifest code/aula-provide-beff-aula.js code/index-1.js code/index-1.js.map code/chunk-2.js code/chunk-2.js.map code/a/one-3.js code/a/one-3.js.map media/intro/logo.svg\n",
                "start-here/code/aula-provide-beff-aula.js | text/javascript | text\n",
                "start-here/code/index-1.js | text/javascript | code index-1.js @beff/aula=./aula-provide-beff-aula.js\n",
                "start-here/code/index-1.js.map | application/json | source map index-1.js\n",
                "start-here/code/chunk-2.js | text/javascript | code chunk-2.js @beff/aula=./aula-provide-beff-aula.js\n",
                "start-here/code/chunk-2.js.map | application/json | source map chunk-2.js\n",
                "start-here/code/a/one-3.js | text/javascript | code a/one-3.js @beff/aula=../aula-provide-beff-aula.js\n",
                "start-here/code/a/one-3.js.map | application/json | source map a/one-3.js\n",
                "start-here/media/intro/logo.svg | image/svg+xml | copy Root intro/logo.svg\n",
                "next/index.html | text/html; charset=utf-8 | text\n",
                "next/aula-bundle.json | application/json | manifest code/aula-provide-beff-aula.js code/index-1.js code/index-1.js.map code/chunk-2.js code/chunk-2.js.map code/next/one-4.js code/next/one-4.js.map\n",
                "next/code/aula-provide-beff-aula.js | text/javascript | text\n",
                "next/code/index-1.js | text/javascript | code index-1.js @beff/aula=./aula-provide-beff-aula.js\n",
                "next/code/index-1.js.map | application/json | source map index-1.js\n",
                "next/code/chunk-2.js | text/javascript | code chunk-2.js @beff/aula=./aula-provide-beff-aula.js\n",
                "next/code/chunk-2.js.map | application/json | source map chunk-2.js\n",
                "next/code/next/one-4.js | text/javascript | code next/one-4.js @beff/aula=../aula-provide-beff-aula.js\n",
                "next/code/next/one-4.js.map | application/json | source map next/one-4.js\n",
                "llms.txt | text/plain; charset=utf-8 | text\n",
                "aula-assets/0d4477013dfba137f512d82888a66e4841f7306cecf8f2c02d6a5118335d1caf/major-125-pulse-0.wav | audio/wav | hosted https://aula.lucasavila.com/aula-ost/stems/0d4477013dfba137f512d82888a66e4841f7306cecf8f2c02d6a5118335d1caf/major-125-pulse-0.wav\n",
                "aula-assets/1c1077cbeb8b63c356eb7eded3829e568d9b3408d724fa96cb43b54c4fce2e89/aula-voice.avw | application/octet-stream | hosted https://aula.lucasavila.com/aula-voice/models/aula-voice/1c1077cbeb8b63c356eb7eded3829e568d9b3408d724fa96cb43b54c4fce2e89/aula-voice.avw\n",
                "aula-assets/56494ee67d533ad227ff0dfd0b1c13ff5aa91f1ad6e596e66c2986ba3005e844/6PWnV0Nq4wu7RVBT.safetensors | application/octet-stream | hosted https://aula.lucasavila.com/aula-models/phonon/56494ee67d533ad227ff0dfd0b1c13ff5aa91f1ad6e596e66c2986ba3005e844/6PWnV0Nq4wu7RVBT.safetensors\n",
                "aula-assets/5cc65cda2c3ff6ee4f3494b2489c0fd66cf0482ce0fd8625811c0c34314d6b51/major-125-pad-0.wav | audio/wav | hosted https://aula.lucasavila.com/aula-ost/stems/5cc65cda2c3ff6ee4f3494b2489c0fd66cf0482ce0fd8625811c0c34314d6b51/major-125-pad-0.wav\n",
                "aula-assets/691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936/tokenizer.json | application/json | hosted https://aula.lucasavila.com/aula-models/phonon/691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936/tokenizer.json\n",
                "aula-assets/99468b7c0f98c26ab8b9a3705f6e4b86ab0a0f4f2b63a97d10c8424b505892c1/major-125-piano-1.wav | audio/wav | hosted https://aula.lucasavila.com/aula-ost/stems/99468b7c0f98c26ab8b9a3705f6e4b86ab0a0f4f2b63a97d10c8424b505892c1/major-125-piano-1.wav\n",
                "aula-assets/a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae/model.q8.gguf | application/octet-stream | hosted https://aula.lucasavila.com/aula-models/phonon/a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae/model.q8.gguf\n",
                "aula-assets/b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85/config.json | application/json | hosted https://aula.lucasavila.com/aula-models/phonon/b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85/config.json\n",
                "aula-assets/bdf535452b431f29c1ba53785bf731840c13faf4b7d197036a400e5c45f970b7/major-125-bass-3.wav | audio/wav | hosted https://aula.lucasavila.com/aula-ost/stems/bdf535452b431f29c1ba53785bf731840c13faf4b7d197036a400e5c45f970b7/major-125-bass-3.wav\n",
            )
        );
        assert_eq!(
            text(&files, "start-here/article/index.html"),
            concat!(
                "<!DOCTYPE html>\n<html data-aula-video lang=\"en\">\n  <head>\n    <base href=\"../../\" />\n",
                "    <script id=\"aula-page\" type=\"application/json\">{\"list\":\"site-0a1b2c3d.json\",",
                "\"weights\":{\"url\":\"aula-assets/1c1077cbeb8b63c356eb7eded3829e568d9b3408d724fa96cb43b54c4fce2e89/aula-voice.avw\",\"host\":\"https://aula.lucasavila.com/aula-voice/models/aula-voice/\",\"name\":\"aula-voice.avw\",\"bytes\":17204864,\"sha256\":\"1c1077cbeb8b63c356eb7eded3829e568d9b3408d724fa96cb43b54c4fce2e89\"},\"language\":\"en\",\"voices\":[\"aula/aula\",\"phonon/maeve\"]}</script>\n",
                "    <script>var e=\"This page is not \\\"isolated\\\".\";</script>\n",
                "    <title>The start-here · Article</title>\n",
                "    <meta property=\"og:title\" content=\"The start-here · Article\" />\n",
                "    <meta property=\"og:description\" content=\"A dot &amp; a &quot;line&quot;.\" />\n  </head>\n",
                "  <body><p>Loading aula…</p></body>\n</html>\n",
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
    fn a_manifest_names_its_format_its_version_and_each_file_with_its_sha256() {
        let videos = [video("start-here", true)];
        let files = site_files(&videos, Some(&source()), PAGE, PLAYER, &page_files(), &options())
            .unwrap()
            .files;
        let Some(SiteContent::Bundle(BundleFile::Manifest(manifest))) = files
            .iter()
            .find(|file| file.path == "start-here/aula-bundle.json")
            .map(|file| &file.content)
        else {
            panic!("no manifest");
        };
        let text = bundle_manifest(&manifest.head, &[("code/index-1.js".into(), b"abc".to_vec())]);
        assert_eq!(
            text,
            concat!(
                "{\"format\":1,\"aula\":\"0.34.0\",\"id\":\"start-here\",\"title\":\"The start-here\",",
                "\"description\":\"A dot & a \\\"line\\\".\",\"language\":\"en\",\"narrator\":\"aula/aula\",",
                "\"music\":{\"track\":\"major-125\",\"seed\":\"seed\"},\"views\":[\"video\",\"article\"],",
                "\"chapters\":1,\"entry\":\"code/index-1.js\",\"files\":[{\"path\":\"code/index-1.js\",",
                "\"sha256\":\"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\",\"bytes\":3}]}",
            )
        );
    }

    #[test]
    fn a_player_reads_a_manifest_of_its_format_and_version_only() {
        let head = "{\"format\":1,\"aula\":\"0.34.0\",\"id\":\"a\",\"entry\":\"code/i.js\"";
        let manifest = bundle_manifest(head, &[("code/i.js".into(), vec![1])]);
        let read = read_bundle("a", &manifest, "0.34.0").unwrap();
        assert_eq!(read, BundleRead { entry: "code/i.js".into(), files: vec!["code/i.js".into()] });
        let other = read_bundle("a", &manifest, "0.35.0").unwrap_err();
        assert_eq!(other.code.as_deref(), Some("bundle-version"));
        assert_eq!(
            other.message,
            "aula 0.34.0 made the bundle of the video a, and this player is aula 0.35.0"
        );
        let format = read_bundle("a", &manifest.replace("\"format\":1", "\"format\":2"), "0.34.0");
        assert_eq!(
            format.unwrap_err().message,
            "the bundle of the video a has the format 2, and this player reads the format 1"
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
    fn a_splash_string_that_the_shell_does_not_give_is_an_error() {
        let options = SiteFilesOptions {
            splash: vec![("loadingAula".into(), "Loading aula…".into())],
            ..options()
        };
        let videos = [video("a", false)];
        let error = site_files(&videos, Some(&source()), PAGE, PLAYER, &page_files(), &options)
            .unwrap_err();
        assert_eq!(error.code.as_deref(), Some("site-page"));
        assert!(error.message.contains("`isolationError`"), "{}", error.message);
        let unknown = PAGE.replace("</body>", "{{aula:footer}}</body>");
        let error =
            site_files(&videos, Some(&source()), &unknown, PLAYER, &page_files(), &self::options())
                .unwrap_err();
        assert!(error.message.contains("`{{aula:footer}}`"), "{}", error.message);
        let error = site_files(
            &videos,
            Some(&source()),
            PAGE,
            PLAYER,
            &["index.html".into()],
            &self::options(),
        )
        .unwrap_err();
        assert_eq!(error.message, "the site page has no entry chunk");
    }

    #[test]
    fn a_player_page_fills_every_slot_for_a_player_of_its_format_only() {
        let manifest: serde_json::Value = serde_json::from_str(&player_manifest("0.34.0")).unwrap();
        assert_eq!(manifest["format"], 1);
        assert_eq!(manifest["aula"], "0.34.0");
        let names = |tag: &str| -> Vec<String> {
            manifest["hosted"][tag]
                .as_array()
                .unwrap()
                .iter()
                .map(|file| file["name"].as_str().unwrap().to_owned())
                .collect()
        };
        assert_eq!(names("en"), ["aula-voice.avw"]);
        assert_eq!(names("pt-BR"), ["aula-voice.avw", "tagger_pt.bin", "labels_pt.txt"]);
        assert_eq!(names("es"), ["aula-voice.avw", "tagger_es.bin", "labels_es.txt"]);
        assert_eq!(
            manifest["hosted"]["en"][0]["url"],
            "https://aula.lucasavila.com/aula-voice/models/aula-voice/1c1077cbeb8b63c356eb7eded3829e568d9b3408d724fa96cb43b54c4fce2e89/aula-voice.avw"
        );
        let page = PlayerPage {
            title: "Finance".into(),
            video: false,
            base: Some("/players/0.34.0/".into()),
            head: String::new(),
            splash: splash("en"),
            data: PageData {
                list: "/v/k3j9/site.json".into(),
                weights_url: "https://host.example/w".into(),
                weights: pinned("w", "ab"),
                language: NarrationLanguage::En,
                voices: vec!["aula/aula".into()],
            },
        };
        let html = player_page(PLAYER, PAGE, &page).unwrap();
        assert!(!html.contains("{{aula:"), "{html}");
        assert!(html.contains("<base href=\"/players/0.34.0/\" />"), "{html}");
        assert!(html.contains("{\"list\":\"/v/k3j9/site.json\","), "{html}");
        let other = player_page(&PLAYER.replace("\"format\":1", "\"format\":2"), PAGE, &page);
        let other = other.unwrap_err();
        assert_eq!(other.code.as_deref(), Some("player-format"));
        assert_eq!(
            other.message,
            "the player has the format 2, and aula writes pages for the format 1"
        );
        assert!(player_page("not json", PAGE, &page).is_err());
    }
}
