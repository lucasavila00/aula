//! The files of a site of `aula build` and `aula dev`: every file of a site, its media type and
//! where its bytes come from, the HTML of each page (its title, its head, its language and its
//! data), the site list (`site-<hash>.json`) and `llms.txt` as text, the bundle of each video
//! (`<video>/`: its manifest `aula-bundle-<hash>.json`, its code and its media files), the paths
//! of the site (the page of each view of each video and of each series, the folder of each video
//! bundle, the name of its manifest), the hosted files that a site has and the place of each, and the headers of cross-origin isolation. It also has the one registry of the narration languages and
//! of the voices (`catalog`), the tagger files (`taggers`) and the music stem library (`stems`):
//! a site lists them, and each hosted file is pinned there. It reads and checks `aula.json`
//! (`aula_json`) with that catalog, and writes its diagnostics. It diffs two snapshots
//! of `aula check --snapshot` (`snapshot`), for `aula diff` and the aula-cloud Worker.
//!
//! It is a separate crate because every file and every path of a site is made here and only here.
//! The CLI reads the built page, gives it here with what its repository says (`site_files`), and writes
//! or serves each file of the list; the page reads the paths from the site list and builds
//! none. A video bundle has the same bytes at every URL: its code imports each package that the
//! player provides from a module of its own bundle, which reads it from the page. A player of the
//! same version of aula reads its manifest, checks its format and its version, and imports its
//! entry file. It also reads the folder of an earlier site through the engine's `files` import
//! (`out::earlier_files_in`), checks that the repository folder and the output folder do not hold each other,
//! and writes the summary line of `aula build`. The id of a video or of a series is percent-encoded
//! in a URL as `encodeURIComponent` does, and stays as written in the name of a file. A hosted
//! file (a weight file of a voice, a stem of the music, a file of a tagger) is at
//! `<origin>/aula-cdn/<key>` on its origin (`key` is `<prefix><name>-<hash>.<ext>`), so its URL never
//! changes and a copy kept by its URL cannot be old. Each file of aula's host is a row of the
//! manifest of `aula-cdn`, which has the origin of the host. No drawing code.

pub mod aula_json;
pub mod catalog;
mod code;
mod files;
pub mod out;
pub mod snapshot;
pub mod stems;
pub mod taggers;
mod voices;

pub mod changes;
pub use changes::{ChangeVideo, change_lines};
pub use code::{BundledContent, BundledFile, NamedFile, named_files};
pub use files::{
    BundleRead, CodeOutput, CopyFile, FileRepository, PageData, PlayerPage, SiteCode, SiteContent,
    SiteFile, SiteFiles, SiteFilesOptions, SiteHost, SiteRoot, SiteSource, SiteSourceSeries,
    SiteSourceVideo, VIDEO_PAGE_MARK, content_type, earlier_files, link_bundle, player_page,
    read_bundle, site_files,
};
pub use out::SiteRemoval;

/// The folder of the player in a site: each file of the npm package of the CLI.
pub const SITE_NPM: &str = "aula-npm/";

/// The folder of the copies of the CDN files in a site (`aula build --copy-cdn`) and in
/// `aula dev`, which serves them from the CLI's asset cache. A copy is at `aula-cdn/<key>`.
pub const SITE_CDN: &str = "aula-cdn/";

/// A file that aula loads from a host, as it is pinned: its host (the base URL of its CDN folder
/// on the host, which ends with `/`), its name on the host (with the hash of its content), its size
/// and its SHA-256.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PinnedFile {
    /// The base URL of its CDN folder on the host.
    pub host: String,
    /// Its name on the host.
    pub name: String,
    /// Its size in bytes.
    pub bytes: u32,
    /// Its SHA-256, in hex.
    pub sha256: String,
}

/// A hosted file where it is loaded from: `path` is `<sha256>/<name>` (its place in the asset
/// cache), `url` is `<origin>/aula-cdn/<key>` (ADR 38), and `key` is its key on aula's host
/// (`<prefix><name>`, where the name has the hash of the content). A site copies the file to `aula-cdn/<key>` and aula-cloud serves
/// it at `aula-cdn/<key>`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HostedFile {
    /// `<sha256>/<name>`.
    pub path: String,
    /// `<origin>/aula-cdn/<key>`.
    pub url: String,
    /// Its key on aula's host (ADR 38): `<prefix><name>`.
    pub key: String,
    /// Its size in bytes.
    pub bytes: u32,
    /// Its SHA-256, in hex.
    pub sha256: String,
}

/// `file` at `<origin>/aula-cdn/<key>`, the one URL shape of a CDN file: `origin` is the `cloud`
/// (the `cloud` field of `aula.json`) when one is given, else the origin of `file.host`; `key` is
/// `<prefix><name>`, where the prefix is the path of `file.host` in `aula-cdn/`. The
/// aula-cloud install gets a file that it does not have from the same path on aula's host.
pub fn hosted_file(file: &PinnedFile, cloud: Option<&str>) -> HostedFile {
    let host_path = host_path(&file.host);
    let in_origin = host_path.strip_prefix('/').unwrap_or(host_path);
    let prefix = in_origin.strip_prefix(SITE_CDN).unwrap_or(in_origin);
    let key = format!("{prefix}{}", file.name);
    let origin = cloud.unwrap_or_else(|| host_origin(&file.host));
    HostedFile {
        url: format!("{origin}/{SITE_CDN}{key}"),
        key,
        path: format!("{}/{}", file.sha256, file.name),
        bytes: file.bytes,
        sha256: file.sha256.clone(),
    }
}

/// The origin of the base URL `host` (`https://assets.example/aula-cdn/aula-ost/stems/` gives
/// `https://assets.example`).
fn host_origin(host: &str) -> &str {
    match host.split_once("://") {
        Some((scheme, rest)) => {
            let end = rest.find('/').unwrap_or(rest.len());
            &host[..scheme.len() + "://".len() + end]
        }
        None => host.find('/').map_or(host, |at| &host[..at]),
    }
}

/// The path of the base URL `host` (`https://assets.example/aula-cdn/aula-ost/stems/` gives
/// `/aula-cdn/aula-ost/stems/`).
fn host_path(host: &str) -> &str {
    let rest = host.split_once("://").map_or(host, |(_, rest)| rest);
    rest.find('/').map_or("/", |at| &rest[at..])
}

/// The message and hint of a failed download of `url`: `cannot download <file> from <url>:
/// <reason>`, where `<file>` is the last part of the URL path.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DownloadFailure {
    /// The message.
    pub message: String,
    /// What to do about it.
    pub hint: String,
}

/// The text and hint of a failed download of `url` with the reason `reason`.
pub fn download_failure(url: &str, reason: &str) -> DownloadFailure {
    let file = url.rsplit('/').next().unwrap_or(url);
    DownloadFailure {
        message: format!("cannot download {file} from {url}: {reason}"),
        hint: "run the command again; if it fails again, report it".to_owned(),
    }
}

/// The host that `aula dev` listens on when `--host` is not given.
pub const DEFAULT_HOST: &str = "127.0.0.1";

/// The URL host to open in a browser for the listen host `host`: `0.0.0.0` and `::` map to
/// loopback so the printed address is clickable.
pub fn open_host(host: &str) -> String {
    if host == "0.0.0.0" {
        return "127.0.0.1".to_owned();
    }
    if host == "::" || host == "[::]" {
        return "[::1]".to_owned();
    }
    if host.contains(':') && !host.starts_with('[') { format!("[{host}]") } else { host.to_owned() }
}

/// The candidates of a file of a site for the URL path `path` (a pathname that starts with `/`),
/// in the order to try them: a path that ends with `/` (or is `/`) is its `index.html`; another
/// path is the path itself and then its `index.html`, as a static host serves a bare folder path.
/// None when a percent-escape is malformed or not UTF-8.
pub fn url_files(path: &str) -> Option<Vec<String>> {
    let rest = path.strip_prefix('/')?;
    let bytes = rest.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%' {
            let high = hex_digit(*bytes.get(at + 1)?)?;
            let low = hex_digit(*bytes.get(at + 2)?)?;
            decoded.push(high * 16 + low);
            at += 3;
        } else {
            decoded.push(bytes[at]);
            at += 1;
        }
    }
    let file = String::from_utf8(decoded).ok()?;
    if file.is_empty() || file.ends_with('/') {
        Some(vec![format!("{file}index.html")])
    } else {
        Some(vec![file.clone(), format!("{file}/index.html")])
    }
}

/// The value of the hex digit `byte`, or none when it is not a hex digit.
fn hex_digit(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

/// A video of a site: its id, the path of each of its views below its folder (`""` for the
/// player, `"article/"`) and the name of the manifest of its bundle.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteVideo {
    /// The id of the video.
    pub id: String,
    /// The path of each view that is on, below the folder of the video.
    pub views: Vec<String>,
    /// The name of the manifest of its bundle, in the folder of the video.
    pub manifest: String,
}

/// What a site is made with besides its videos: the ids of the
/// series that have a page, the hosted files that the page can load, and whether the page loads
/// them from the site (`aula-cdn/`) or from their hosts.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteOptions {
    /// The ids of the series with a page of their own (in a library).
    pub series: Vec<String>,
    /// The hosted files that the page can load.
    pub hosted: Vec<PinnedFile>,
    /// True when the page loads the hosted files from the site (`SITE_CDN`).
    pub local_assets: bool,
    /// The aula-cloud install that the page loads the hosted files from when they are not in the
    /// site (the `cloud` field of `aula.json`); none: their hosts.
    pub cloud: Option<String>,
}

/// A file of a site: its URL from the site root (`href`, the ids percent-encoded), its path in
/// the site's folder (`file`, the ids as written), and the site root from the folder of the
/// file (`root`: `../` for each folder).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PagePath {
    /// The URL from the site root.
    pub href: String,
    /// The path of the file from the site root.
    pub file: String,
    /// The site root from the folder of the file.
    pub root: String,
}

/// The paths of a video: the page of each view, in the order of `SiteVideo::views`, and the
/// folder of its bundle.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct VideoPaths {
    /// The id of the video.
    pub id: String,
    /// The page of each view.
    pub views: Vec<PagePath>,
    /// The URL of the folder of its bundle from the site root: `<id>/`, the id percent-encoded.
    pub bundle: String,
    /// The name of the manifest of its bundle, in that folder.
    pub manifest: String,
}

/// The page of a series.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SeriesPaths {
    /// The id of the series.
    pub id: String,
    /// Its page.
    pub page: PagePath,
}

/// The paths of a site.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SitePaths {
    /// The page of each series.
    pub series: Vec<SeriesPaths>,
    /// The paths of each video.
    pub videos: Vec<VideoPaths>,
    /// Each hosted file that the page can load, where it loads it from.
    pub hosted: Vec<HostedFile>,
}

/// The bytes that `encodeURIComponent` keeps as they are.
fn unreserved(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte)
}

/// `text` percent-encoded as `encodeURIComponent` does: every UTF-8 byte that is not unreserved
/// is `%XX`.
pub fn encode_component(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if unreserved(byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// The page (`index.html`) of the folder `folder` (`folder` as written, ending with `/`) below
/// the folder of the id `id`.
fn page(id: &str, folder: &str) -> PagePath {
    let depth = 1 + folder.matches('/').count();
    PagePath {
        href: format!("{}/{folder}", encode_component(id)),
        file: format!("{id}/{folder}index.html"),
        root: "../".repeat(depth),
    }
}

/// The paths of the site of `videos`.
pub fn site_paths(videos: &[SiteVideo], options: &SiteOptions) -> SitePaths {
    SitePaths {
        series: options
            .series
            .iter()
            .map(|id| SeriesPaths { id: id.clone(), page: page(id, "") })
            .collect(),
        videos: videos
            .iter()
            .map(|video| VideoPaths {
                id: video.id.clone(),
                views: video.views.iter().map(|view| page(&video.id, view)).collect(),
                bundle: format!("{}/", encode_component(&video.id)),
                manifest: video.manifest.clone(),
            })
            .collect(),
        hosted: options
            .hosted
            .iter()
            .map(|file| {
                let hosted = hosted_file(file, None);
                if options.local_assets {
                    HostedFile { url: format!("{SITE_CDN}{}", hosted.key), ..hosted }
                } else {
                    hosted_file(file, options.cloud.as_deref())
                }
            })
            .collect(),
    }
}

/// The headers of a page that is cross-origin isolated: `aula dev` sends them, and the service
/// worker of a static site adds them to each response of the site. aula's pages load files of
/// their own origin, and the hosted files with CORS (`fetch`), which `require-corp` accepts. So
/// `require-corp` blocks nothing, and it works in Safari, which has no `credentialless`.
pub fn isolation_headers() -> Vec<(String, String)> {
    [
        ("Cross-Origin-Opener-Policy", "same-origin"),
        ("Cross-Origin-Embedder-Policy", "require-corp"),
        ("Cross-Origin-Resource-Policy", "same-origin"),
    ]
    .into_iter()
    .map(|(name, value)| (name.to_owned(), value.to_owned()))
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pinned(host: &str, name: &str) -> PinnedFile {
        PinnedFile { host: host.into(), name: name.into(), bytes: 3, sha256: "ab12".into() }
    }

    fn video(id: &str) -> SiteVideo {
        SiteVideo {
            id: id.into(),
            views: vec!["".into(), "article/".into()],
            manifest: String::new(),
        }
    }

    #[test]
    fn an_id_with_a_space_and_a_hash_is_encoded_in_a_url_only() {
        let options = SiteOptions {
            series: vec!["a b#c".into()],
            hosted: vec![],
            local_assets: false,
            cloud: None,
        };
        let paths = site_paths(&[video("next steps#2")], &options);
        let views = &paths.videos[0].views;
        assert_eq!(views[0].href, "next%20steps%232/");
        assert_eq!(views[0].file, "next steps#2/index.html");
        assert_eq!(views[1].href, "next%20steps%232/article/");
        assert_eq!(paths.series[0].page.href, "a%20b%23c/");
        assert_eq!(paths.series[0].page.file, "a b#c/index.html");
    }

    #[test]
    fn the_encoding_is_the_one_of_encode_uri_component() {
        assert_eq!(encode_component("a&b/c?d=é~*'()!"), "a%26b%2Fc%3Fd%3D%C3%A9~*'()!");
    }

    #[test]
    fn a_hosted_file_of_each_kind_is_at_its_name_in_the_cdn_folder_of_its_origin_or_in_the_site() {
        let hosted = vec![
            pinned("https://voice.example/aula-cdn/v1/", "aula-voice-ab12.avw"),
            pinned("https://music.example/aula-cdn/", "major-125-bass-ab12.wav"),
            pinned("https://models.example/aula-cdn/spacy/", "tagger_pt-ab12.bin"),
        ];
        let public = SiteOptions {
            series: vec![],
            hosted: hosted.clone(),
            local_assets: false,
            cloud: None,
        };
        let urls: Vec<String> =
            site_paths(&[], &public).hosted.into_iter().map(|file| file.url).collect();
        assert_eq!(
            urls,
            vec![
                "https://voice.example/aula-cdn/v1/aula-voice-ab12.avw",
                "https://music.example/aula-cdn/major-125-bass-ab12.wav",
                "https://models.example/aula-cdn/spacy/tagger_pt-ab12.bin",
            ]
        );
        let cloud = SiteOptions { cloud: Some("https://videos.example".into()), ..public.clone() };
        let files = site_paths(&[], &cloud).hosted;
        assert_eq!(files[0].url, "https://videos.example/aula-cdn/v1/aula-voice-ab12.avw");
        assert_eq!(files[1].url, "https://videos.example/aula-cdn/major-125-bass-ab12.wav");
        assert_eq!(files[2].url, "https://videos.example/aula-cdn/spacy/tagger_pt-ab12.bin");
        let local = SiteOptions { local_assets: true, ..cloud };
        let files = site_paths(&[], &local).hosted;
        assert_eq!(files[0].url, "aula-cdn/v1/aula-voice-ab12.avw");
        assert_eq!(files[0].path, "ab12/aula-voice-ab12.avw");
        assert_eq!(files[0].key, "v1/aula-voice-ab12.avw");
        assert_eq!((files[1].bytes, files[1].sha256.as_str()), (3, "ab12"));
    }
}
