//! The files of a site: the list of every file of `aula build`, with where its bytes come from, and the HTML of each page. The
//! shell reads the built page, gives it here with the `aula.json` and the videos, and writes each file of the list.
//!
//! The built page is a template with three slots (`{{aula:<name>}}`): the language of the page
//! (`<html lang="{{aula:lang}}">`), its title (`<title>{{aula:title}}</title>`) and its data
//! (`{{aula:data}}`, the JSON of the page's data element). The page carries the text of each
//! language, and shows the text of its `lang`: no host gives a string. Another slot is an error.

use crate::markdown;
use aula_cdn::{HostedFile, Pin, hosted_file};
use aula_contract::aula_json::{AulaJson, DeclaredPlaylist, DeclaredVideo};
use aula_contract::{AfterVideo, MIX_FOLDER, NarrationLanguage, PlayerVideo};
use aula_diagnostic::Diagnostic;
use aula_voices::live_voice;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use ts_rs::TS;

use html_escape::encode_double_quoted_attribute;

use crate::code::sha256;
use crate::out::list_name;
use crate::site_list::{SiteList, SiteListPlaylist, SiteListVideo};
use crate::{SiteOptions, site_paths};

/// Where the bytes of a file of a site come from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SiteContent {
    /// This text: a page, the site list or `llms.txt`.
    Text(String),
    /// A copy of the file of the built page with this path, one of `player_files`.
    Page(String),
    /// A copy of a hosted file, read from its host (through the asset cache).
    Hosted(HostedFile),
    /// The file of a video with this name, which the CLI made (`SiteFilesOptions::saved_files`).
    Saved(String),
}

/// A file of a site: its path from the site root and its content.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteOutputFile {
    /// The path from the site root, the ids as written.
    pub path: String,
    /// Its content.
    pub content: SiteContent,
}

/// A video of a site: what its text and its theme say, and what the build saved. Its title and its chapters are in the
/// `aula.json`.
#[derive(Clone, Debug, PartialEq)]
pub struct SiteSourceVideo {
    /// Its `localId`.
    pub local_id: String,
    /// The first paragraph of its text; none when it has none or its text does not read.
    pub description: Option<String>,
    /// The notice of its theme, when it has one.
    pub notice: Option<String>,
    /// The track and the seed of its music, when it has music.
    pub music: Option<(String, String)>,
    /// What the player knows of it before it loads a file: a `PlayerVideo` of `aula-contract`.
    pub player: Value,
    /// The name of the PNG file of its thumbnail: one of `SiteFilesOptions::saved_files`.
    pub thumbnail: String,
}

/// A video of a site, with what the `aula.json` declares of it.
#[derive(Clone, Copy)]
struct Video<'a> {
    declared: &'a DeclaredVideo,
    source: &'a SiteSourceVideo,
}

impl<'a> Video<'a> {
    /// The video `source` of the project of `json`. An error when the project does not list it.
    fn of(source: &'a SiteSourceVideo, json: &'a AulaJson) -> Result<Self, Diagnostic> {
        match json.video(&source.local_id) {
            Some(declared) => Ok(Self { declared, source }),
            None => Err(Diagnostic::error(format!("the site lists no video {}", source.local_id))
                .code("site-page")),
        }
    }
}

/// What a site is made with besides its videos and its page.
#[derive(Clone, Debug, PartialEq)]
pub struct SiteFilesOptions {
    /// The base path of the site; none: each page has its own.
    pub base: Option<String>,
    /// True when the page loads the hosted files from the site, which has copies of them.
    pub local_assets: bool,
    /// The name of each file of the videos, in [`MIX_FOLDER`].
    pub saved_files: Vec<String>,
    /// True when the browser speaks the sentences: the site has the model of the voice and the music. False: the final
    /// sounds are files.
    pub live: bool,
}

/// The attribute of the root element of a page that plays a video: the player, the article and
/// the slides of a video. The script in the head of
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
/// The start of each loading screen of the template, before its name. A page keeps one of them (`loading_screen`).
const SCREEN: &str = "<section id=\"splash\" data-aula-screen=\"";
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

/// `value` as JSON.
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
        let html = format!(r#"<html{mark} lang="{}">"#, encode_double_quoted_attribute(language));
        let page = self.0.replacen(HTML_SLOT, &html, 1).replacen(
            TITLE_SLOT,
            &format!("<title>{}</title>{head}", encode_double_quoted_attribute(title)),
            1,
        );
        match base {
            Some(base) => page.replacen(
                HEAD,
                &format!("{HEAD}\n    <base href=\"{}\" />", encode_double_quoted_attribute(base)),
                1,
            ),
            None => page,
        }
    }
}

/// The tags of the head of a page after its title: its Open Graph tags (its title and,
/// when it has one, its description).
fn head_tags(title: &str, description: Option<&str>) -> String {
    let mut head = format!(
        "\n    <meta property=\"og:title\" content=\"{}\" />",
        encode_double_quoted_attribute(title)
    );
    if let Some(description) = description {
        head.push_str(&format!(
            "\n    <meta property=\"og:description\" content=\"{}\" />",
            encode_double_quoted_attribute(description)
        ));
    }
    head
}

/// The hosted files of a site of `projects` whose pages speak, sorted by SHA-256, each one time: the weight file
/// of the live voice of the language of the project, and the stems of each video. Then that weight file.
fn hosted_files(
    projects: &[SiteSourceVideo],
    language: NarrationLanguage,
) -> Result<(Vec<Pin>, Pin), Diagnostic> {
    let weights = live_voice(language).weights;
    let mut files = vec![weights];
    for (track, seed) in projects.iter().filter_map(|project| project.music.as_ref()) {
        let picked = aula_sound::library::pick(track, seed)
            .map_err(|message| Diagnostic::error(message).code("music-error"))?;
        files.extend(picked.files);
    }
    files.sort_by(|a, b| a.sha256.cmp(b.sha256));
    files.dedup_by(|a, b| a.sha256 == b.sha256);
    Ok((files, weights))
}

/// A hosted file that a page loads.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PageFile {
    /// Its URL, absolute or from the site root.
    pub(crate) url: String,
    /// Its SHA-256, in hex: the page checks the download with it.
    pub(crate) sha256: String,
}

/// The data of a page, in the data element of its HTML: the page reads it before its site list.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PageData {
    /// The URL of the site list, from the site root or absolute.
    list: String,
    /// The language of the project.
    language: NarrationLanguage,
    /// The weight file of the voice that the browser speaks. None: the page is prebuilt, and it only plays files.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    live: Option<PageFile>,
    /// A hash of the names of the files of the player and of the videos: the open page compares it with the server.
    version: String,
    /// The URL of the folder of the files of the videos, from the site root: the name of a file comes after it.
    files: String,
    /// What the player knows of each video before it loads a file, by its `localId`.
    #[ts(as = "BTreeMap<String, PlayerVideo>")]
    videos: BTreeMap<String, Value>,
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
fn loading_screen(page: &HtmlPage<'_>) -> &'static str {
    match page.video {
        None => "list",
        Some(ViewName::Video) => "video",
        Some(ViewName::Article) => "article",
        Some(ViewName::Slides) => "slides",
    }
}

/// A page of a site: its path, its title, the view of the video that it plays (its root element has
/// `VIDEO_PAGE_MARK`; none: a page of the list), its `<base href>`, which is the site root, and its description.
struct HtmlPage<'a> {
    path: &'a str,
    title: &'a str,
    video: Option<ViewName>,
    base: Option<&'a str>,
    description: Option<&'a str>,
}

/// The HTML of `page` with the data `data`: the template `template` (the `index.html` of a player, with its slots
/// `{{aula:<name>}}`) with every slot filled. `aula build` writes each page of a static host
/// with it. Only a page whose browser speaks has the `VOICE_SCRIPT`. Each
/// page has one loading screen (`loading_screen`). An error
/// when the template is not one of this version.
fn player_page(template: &str, page: &HtmlPage<'_>, data: &PageData) -> Result<String, Diagnostic> {
    let mut html = template.to_owned();
    if data.live.is_none() {
        html = without(&html, VOICE_SCRIPT)?;
    }
    let shown = loading_screen(page);
    let screens = template.split(SCREEN).skip(1).filter_map(|rest| rest.split('"').next());
    let (kept, others): (Vec<_>, Vec<_>) = screens.partition(|screen| *screen == shown);
    if kept.is_empty() {
        return Err(page_error(format!("the site page has no loading screen `{shown}`")));
    }
    for screen in others {
        html = without(&html, &format!("{SCREEN}{screen}\">"))?;
    }
    Ok(Template::new(&html, &json(data))?.page(
        data.language.tag(),
        page.title,
        page.video.is_some(),
        page.base,
        &head_tags(page.title, page.description),
    ))
}

/// A file of a site at `path`.
fn file(path: impl Into<String>, content: SiteContent) -> SiteOutputFile {
    SiteOutputFile { path: path.into(), content }
}

/// A view of a video: a page of the site that shows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum ViewName {
    /// The player.
    Video,
    /// The article.
    Article,
    /// The slides.
    Slides,
}

impl ViewName {
    /// Each view, in the order of the switch of the page.
    pub const ALL: [ViewName; 3] = [ViewName::Video, ViewName::Article, ViewName::Slides];

    /// The folder of its page below the folder of the video: empty for the player.
    pub fn folder(self) -> &'static str {
        match self {
            ViewName::Video => "",
            ViewName::Article => "article/",
            ViewName::Slides => "slides/",
        }
    }
}

/// The videos of `playlist`, in order, of all those of the site, `videos`.
fn videos_of<'a>(
    playlist: &'a DeclaredPlaylist,
    videos: &'a [Video<'a>],
) -> impl Iterator<Item = Video<'a>> {
    let of = |video: &DeclaredVideo| {
        videos.iter().find(|one| one.declared.local_id == video.local_id).copied()
    };
    playlist.videos.iter().filter_map(of)
}

/// The playlists of the site list.
fn listed_playlists(source: &AulaJson, videos: &[Video<'_>]) -> Vec<SiteListPlaylist> {
    let order = || {
        source.playlists.iter().map(|playlist| {
            let ids = videos_of(playlist, videos).map(|video| video.declared.local_id.clone());
            (playlist.title.as_str(), ids.collect())
        })
    };
    let video = |Video { declared, source }: Video<'_>| SiteListVideo {
        local_id: declared.local_id.clone(),
        title: declared.title.clone(),
        description: source.description.clone(),
        chapters: declared.chapters.len() as u32,
        thumbnail: format!("{MIX_FOLDER}{}", source.thumbnail),
        after: AfterVideo::of(order(), |id| *id == declared.local_id),
    };
    let playlist = |playlist: &DeclaredPlaylist| SiteListPlaylist {
        id: playlist.id.clone(),
        title: playlist.title.clone(),
        description: playlist.description.clone(),
        videos: videos_of(playlist, videos).map(video).collect(),
    };
    source.playlists.iter().map(playlist).collect()
}

/// The files of the site of `projects`, with the built page `page` (its `index.html`) and the files `player_files` of
/// the player (paths from the folder of the page): each file of the player, the site list, the root page, the page of each
/// playlist and of each view of each video, `llms.txt`, with `local_assets` the copies of the hosted files, and the files
/// of the videos (`saved_files`). A site that is not `live` has no hosted file. `source` is the `aula.json` of the project:
/// the title and the chapters of each video, and the install that has the hosted files (`cloud`), come from it.
///
/// An error when the page is not a template of this version, or when `--base` does not start and end with `/`.
pub fn site_files(
    projects: &[SiteSourceVideo],
    source: &AulaJson,
    page: &str,
    player_files: &[String],
    options: &SiteFilesOptions,
) -> Result<Vec<SiteOutputFile>, Diagnostic> {
    if let Some(base) = &options.base
        && !(base.starts_with('/') && base.ends_with('/'))
    {
        return Err(Diagnostic::error(format!("--base {base} must start and end with /"))
            .code("wrong-argument")
            .hint("for example --base /aula/"));
    }
    let language = source.language;
    let videos =
        projects.iter().map(|one| Video::of(one, source)).collect::<Result<Vec<_>, _>>()?;
    let (hosted, weights) = if !options.live {
        (Vec::new(), None)
    } else {
        let (files, weights) = hosted_files(projects, language)?;
        (files, Some(weights))
    };
    let playlists = listed_playlists(source, &videos);
    let local_ids: Vec<String> = projects.iter().map(|video| video.local_id.clone()).collect();
    let paths = site_paths(
        &local_ids,
        &SiteOptions {
            playlists: playlists.iter().map(|playlist| playlist.id.clone()).collect(),
            hosted: hosted.clone(),
            local_assets: options.local_assets,
            cloud: source.cloud.clone(),
        },
    );
    let live = weights.and_then(|weights| {
        paths.hosted.iter().find(|file| file.sha256 == weights.sha256).cloned()
    });
    let mut files: Vec<SiteOutputFile> =
        player_files.iter().map(|one| file(one.as_str(), SiteContent::Page(one.clone()))).collect();
    let sections = llms_sections(source, &videos);
    if sections.iter().any(|section| !section.videos.is_empty()) {
        files.push(file(
            "llms.txt",
            SiteContent::Text(markdown::llms_txt(&source.title, &sections)),
        ));
    }
    if options.local_assets {
        for pinned in &hosted {
            let hosted = hosted_file(pinned, source.cloud.as_deref());
            files.push(file(hosted.site_path(), SiteContent::Hosted(hosted)));
        }
    }
    for name in &options.saved_files {
        files.push(file(format!("{MIX_FOLDER}{name}"), SiteContent::Saved(name.clone())));
    }
    // The pages: the root, each playlist and each view of each video. They name the site list, so they come after it.
    let base = options.base.as_deref();
    let mut pages = Vec::new();
    pages.push(HtmlPage {
        path: "index.html",
        title: &source.title,
        video: None,
        base,
        description: source.description.as_deref(),
    });
    for (playlist, playlist_page) in playlists.iter().zip(&paths.playlists) {
        pages.push(HtmlPage {
            path: &playlist_page.file,
            title: &playlist.title,
            video: None,
            base: Some(base.unwrap_or(&playlist_page.root)),
            description: playlist.description.as_deref(),
        });
    }
    for (video, views) in videos.iter().zip(&paths.videos) {
        for (view_page, view) in views.iter().zip(ViewName::ALL) {
            pages.push(HtmlPage {
                path: &view_page.file,
                title: &video.declared.title,
                video: Some(view),
                base: Some(base.unwrap_or(&view_page.root)),
                description: video.source.description.as_deref(),
            });
        }
    }
    let every: Vec<String> = files
        .iter()
        .map(|one| one.path.clone())
        .chain(pages.iter().map(|page| page.path.to_owned()))
        .collect();
    let list = json(&SiteList {
        title: source.title.clone(),
        description: source.description.clone(),
        playlists: playlists.clone(),
        hosted: paths.hosted,
        files: every,
    });
    let list_file = list_name(&list);
    files.push(file(list_file.as_str(), SiteContent::Text(list)));
    let data = PageData {
        version: site_version(page, &list_file),
        list: list_file,
        language,
        live,
        files: MIX_FOLDER.to_owned(),
        videos: projects.iter().map(|one| (one.local_id.clone(), one.player.clone())).collect(),
    };
    for one in pages {
        let html = player_page(page, &one, &data)?;
        files.push(file(one.path, SiteContent::Text(html)));
    }
    Ok(files)
}

/// The sections of `llms.txt`: the videos, each linking its article page, under the title of its
/// playlist.
fn llms_sections(source: &AulaJson, videos: &[Video<'_>]) -> Vec<markdown::LlmsSection> {
    let section = |playlist: &DeclaredPlaylist| markdown::LlmsSection {
        heading: playlist.title.clone(),
        videos: videos_of(playlist, videos)
            .map(|video| markdown::LlmsVideo {
                href: crate::page(&video.declared.local_id, ViewName::Article.folder()).href,
                title: video.declared.title.clone(),
                notice: video.source.notice.clone(),
            })
            .collect(),
    };
    source.playlists.iter().map(section).collect()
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
pub(crate) fn earlier_files(bundle: &str) -> Result<Vec<String>, Diagnostic> {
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

    fn video(local_id: &str, full: bool) -> SiteSourceVideo {
        SiteSourceVideo {
            local_id: local_id.into(),
            description: full.then(|| "A dot & a \"line\".".into()),
            notice: None,
            music: full.then(|| ("major-125".into(), "seed".into())),
            player: serde_json::json!({ "narrator": "aula/george" }),
            thumbnail: "ef.png".into(),
        }
    }

    fn source() -> AulaJson {
        let text = r#"{"language": "en", "theme": "./theme.ts", "title": "Course", "description": "Two lessons.", "playlists": [
            {"id": "basics", "title": "The basics", "videos": [
                {"localId": "start-here", "title": "The start-here", "music": false, "thumbnail": "start-here/thumbnail.ts", "chapters": ["start-here/a.ts", "start-here/b.ts"]},
                {"localId": "next", "title": "The next", "music": false, "thumbnail": "next/thumbnail.ts", "chapters": []}
            ]}
        ]}"#;
        aula_contract::aula_json::read("aula.json", Some(text)).unwrap()
    }

    fn options() -> SiteFilesOptions {
        let saved_files = ["ab", "cd.svg", "ef.png"].map(str::to_owned).into();
        SiteFilesOptions { base: None, local_assets: true, saved_files, live: true }
    }

    fn player_files() -> Vec<String> {
        vec!["aula-npm/assets/index-0a1b2c3d.js".into()]
    }

    /// The name of the site list of `files`.
    fn list_of(files: &[SiteOutputFile]) -> &str {
        let list = files.iter().find(|file| file.path.starts_with("site-"));
        &list.expect("a site list").path
    }

    fn text<'a>(files: &'a [SiteOutputFile], path: &str) -> &'a str {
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

    /// One line for each file, masked and then sorted: its path and the kind of its content. `hosted_files` puts the hosted
    /// files in the order of their hashes, so a new voice file changes that order.
    fn listing(files: &[SiteOutputFile]) -> String {
        let mut lines: Vec<String> = files
            .iter()
            .map(|file| {
                let kind = match &file.content {
                    SiteContent::Text(_) => "text".to_owned(),
                    SiteContent::Page(path) => format!("page {path}"),
                    SiteContent::Hosted(hosted) => format!("hosted {}", hosted.url()),
                    SiteContent::Saved(name) => format!("saved {name}"),
                };
                masked(&format!("{} | {kind}\n", file.path))
            })
            .collect();
        lines.sort();
        lines.concat()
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
    fn a_site_that_does_not_speak_has_no_file_that_makes_speech_and_no_music() {
        let videos = [video("start-here", true)];
        let options = SiteFilesOptions { live: false, ..options() };
        let files = site_files(&videos, &source(), PAGE, &player_files(), &options).unwrap();
        let paths = files.iter().map(|file| file.path.as_str());
        let page: Vec<&str> = paths.filter(|path| !path.ends_with(".html")).collect();
        let list = list_of(&files);
        let player = "aula-npm/assets/index-0a1b2c3d.js";
        assert_eq!(
            page,
            [player, "llms.txt", "aula-mix/ab", "aula-mix/cd.svg", "aula-mix/ef.png", list]
        );
        let listed = text(&files, list);
        assert!(listed.contains("\"hosted\":[]"));
        assert!(listed.contains("\"thumbnail\":\"aula-mix/ef.png\""), "{listed}");
        let html = text(&files, "start-here/index.html");
        assert!(!html.contains("speak()") && !html.contains("\"live\""), "{html}");
    }

    #[test]
    fn the_files_of_a_site_of_two_videos_with_copies_of_the_hosted_files() {
        let videos = [video("start-here", true), video("next", false)];
        let files = site_files(&videos, &source(), PAGE, &player_files(), &options()).unwrap();
        assert_eq!(
            listing(&files),
            concat!(
                "aula-cdn/aula-ost/stems/major-125-bass-3-<hash>.wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-bass-3-<hash>.wav\n",
                "aula-cdn/aula-ost/stems/major-125-pad-0-<hash>.wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-pad-0-<hash>.wav\n",
                "aula-cdn/aula-ost/stems/major-125-piano-1-<hash>.wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-piano-1-<hash>.wav\n",
                "aula-cdn/aula-ost/stems/major-125-pulse-0-<hash>.wav | hosted <origin>/aula-cdn/aula-ost/stems/major-125-pulse-0-<hash>.wav\n",
                "aula-cdn/aula-voice/models/aula-voice-george/aula-voice-<hash>.avw | hosted <origin>/aula-cdn/aula-voice/models/aula-voice-george/aula-voice-<hash>.avw\n",
                "aula-mix/ab | saved ab\n",
                "aula-mix/cd.svg | saved cd.svg\n",
                "aula-mix/ef.png | saved ef.png\n",
                "aula-npm/assets/index-<hash>.js | page aula-npm/assets/index-<hash>.js\n",
                "basics/index.html | text\n",
                "index.html | text\n",
                "llms.txt | text\n",
                "next/article/index.html | text\n",
                "next/index.html | text\n",
                "next/slides/index.html | text\n",
                "site-<hash>.json | text\n",
                "start-here/article/index.html | text\n",
                "start-here/index.html | text\n",
                "start-here/slides/index.html | text\n",
            )
        );
        assert_eq!(
            masked(text(&files, "start-here/article/index.html")),
            concat!(
                "<!DOCTYPE html>\n<html data-aula-video lang=\"en\">\n  <head>\n    <base href=\"../../\" />\n",
                "    <script id=\"aula-page\" type=\"application/json\">{\"list\":\"site-<hash>.json\",",
                "\"language\":\"en\",\"live\":{\"url\":\"aula-cdn/aula-voice/models/aula-voice-george/aula-voice-<hash>.avw\",\"sha256\":\"<sha256>\"},\"version\":\"<sha256>\",",
                "\"files\":\"aula-mix/\",\"videos\":{\"next\":{\"narrator\":\"aula/george\"},\"start-here\":{\"narrator\":\"aula/george\"}}}</script>\n",
                "    <script data-aula-host=\"static\">check()</script>\n",
                "    <script data-aula-voice>speak()</script>\n",
                "    <title>The start-here</title>\n",
                "    <meta property=\"og:title\" content=\"The start-here\" />\n",
                "    <meta property=\"og:description\" content=\"A dot &amp; a &quot;line&quot;.\" />\n  </head>\n",
                "  <body>\n    \n    \n    <section id=\"splash\" data-aula-screen=\"article\">an article</section>\n",
                "    \n    <p><span lang=\"en\">Loading aula…</span></p></body>\n</html>\n",
            )
        );
        // The title and the number of the chapters of a video are those of the `aula.json`.
        let list = text(&files, list_of(&files));
        for video in [
            r#"{"localId":"start-here","title":"The start-here","description":"A dot & a \"line\".","chapters":2,"#,
            r#"{"localId":"next","title":"The next","description":null,"chapters":0,"#,
        ] {
            assert!(list.contains(video), "{list}");
        }
        let root = text(&files, "index.html");
        assert!(root.contains("<html lang=\"en\">\n  <head>\n    <script"), "{root}");
        assert!(
            root.contains(concat!(
                "<title>Course</title>\n",
                "    <meta property=\"og:title\" content=\"Course\" />\n",
                "    <meta property=\"og:description\" content=\"Two lessons.\" />\n  </head>",
            )),
            "{root}"
        );
        assert!(text(&files, "next/index.html").contains("<title>The next</title>"));
        // `llms.txt` links the article page of each video.
        assert_eq!(
            text(&files, "llms.txt"),
            "# Course\n\n## The basics\n\n- [The start-here](start-here/article/)\n- [The next](next/article/)\n"
        );
    }

    #[test]
    fn each_file_has_the_hash_of_its_bytes_in_its_name_and_names_only_files_of_the_site() {
        let videos = [video("start-here", true), video("next", false)];
        let files = site_files(&videos, &source(), PAGE, &player_files(), &options()).unwrap();
        let list = list_of(&files);
        assert_eq!(list, list_name(text(&files, list)));
        // The next build removes each file that the list names.
        let other = files.iter().filter(|one| one.path != list).map(|one| &one.path);
        let mut named = earlier_files(text(&files, list)).unwrap();
        let mut other: Vec<String> = other.cloned().collect();
        named.sort();
        other.sort();
        assert_eq!(named, other);
        assert!(text(&files, "index.html").contains(&format!("{{\"list\":\"{list}\",")));
    }

    #[test]
    fn a_slot_other_than_the_language_the_title_and_the_data_is_an_error() {
        let videos = [video("start-here", false)];
        let unknown = PAGE.replace("</body>", "{{aula:splash.loadingAula}}</body>");
        let error =
            site_files(&videos, &source(), &unknown, &player_files(), &options()).unwrap_err();
        assert_eq!(error.code.as_deref(), Some("site-page"));
        assert!(error.message.contains("`{{aula:splash.loadingAula}}`"), "{}", error.message);
    }

    #[test]
    fn a_page_has_its_base() {
        let options = SiteFilesOptions { base: Some("/players/".into()), ..options() };
        let videos = [video("start-here", false)];
        let files = site_files(&videos, &source(), PAGE, &player_files(), &options).unwrap();
        for page in ["index.html", "start-here/article/index.html"] {
            let html = text(&files, page);
            assert!(!html.contains("{{aula:"), "{html}");
            assert!(html.contains("<base href=\"/players/\" />"), "{html}");
        }
    }

    #[test]
    fn a_page_has_the_skeleton_of_its_view() {
        let videos = [video("start-here", false), video("next", false)];
        let files = site_files(&videos, &source(), PAGE, &player_files(), &options()).unwrap();
        for (page, name) in [
            ("index.html", "list"),
            ("basics/index.html", "list"),
            ("next/index.html", "video"),
            ("next/article/index.html", "article"),
            ("next/slides/index.html", "slides"),
        ] {
            let screens = text(&files, page).split("data-aula-screen=\"").skip(1);
            let screens: Vec<_> = screens.map(|rest| rest.split('"').next().unwrap()).collect();
            assert_eq!(screens, [name]);
        }
        let old = PAGE.replace("data-aula-screen=\"slides\"", "data-aula-screen=\"other\"");
        let error = site_files(&videos, &source(), &old, &player_files(), &options()).unwrap_err();
        assert_eq!(error.message, "the site page has no loading screen `slides`");
    }

    #[test]
    fn the_version_of_a_page_is_of_its_player_and_its_list() {
        let version = |template: &str, videos: &[SiteSourceVideo], page: &str| {
            let files =
                site_files(videos, &source(), template, &player_files(), &options()).unwrap();
            text(&files, page).split("\"version\":").nth(1).unwrap()[..66].to_owned()
        };
        let videos = [video("start-here", false), video("next", false)];
        let first = version(PAGE, &videos, "index.html");
        assert_eq!(first, version(PAGE, &videos, "next/index.html"));
        assert_ne!(first, version(PAGE, &videos[..1], "index.html"));
        let other = PAGE.replace("</body>", " </body>");
        assert_ne!(first, version(&other, &videos, "index.html"));
    }
}
