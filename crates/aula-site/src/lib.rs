//! The files of a site of `aula site` and `aula web`: every file of a site, its media type and
//! where its bytes come from, the HTML of each page (its title, its head, its language and its
//! splash), the paths of the site (the page of each view of each video and of each series, the
//! Markdown file of a video, the name of the site bundle), the hosted files that a site has and
//! the place of each, and the headers of cross-origin isolation. It also has the one registry of
//! the narration languages and of the voices (`catalog`): a site lists the voices, and each
//! hosted file of a voice is pinned there. It reads and checks `aula.json` (`aula_json`) with that
//! catalog, and writes its diagnostics.
//!
//! It is a separate crate because every file and every path of a site is made here and only here.
//! The CLI reads the built page, gives it here with what its root says (`site_files`), and writes
//! or serves each file of the list; the page reads the paths from the site bundle and builds
//! none. The id of a video or of a series is percent-encoded in a URL as `encodeURIComponent`
//! does, and stays as written in the name of a file. A hosted file (a weight file of a voice, a
//! stem of the music, a file of a tagger) is at `<sha256>/<file>` of its host, so its URL never
//! changes and a copy kept by its URL cannot be old. No drawing code.

pub mod aula_json;
pub mod catalog;
mod files;
mod voices;

pub use files::{
    BundleFile, BundlePaths, CodeFile, CopyFile, FileRoot, LanguageFiles, PageVideo, SiteCode,
    SiteContent, SiteFile, SiteFilesOptions, SiteSeries, content_type, earlier_files, escape_html,
    site_files,
};

/// The folder of the hosted files in a site that has copies of them (`aula site --copy-assets`)
/// and in `aula web`, which serves them from the CLI's asset cache.
pub const SITE_ASSETS: &str = "aula-assets/";

/// A file that aula loads from a host, as it is pinned: its host (a base URL that ends with
/// `/`), its name on the host, its size and its SHA-256.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PinnedFile {
    /// The base URL of its host.
    pub host: String,
    /// Its name on the host.
    pub name: String,
    /// Its size in bytes.
    pub bytes: u32,
    /// Its SHA-256, in hex.
    pub sha256: String,
}

/// A hosted file where it is loaded from: `path` is `<sha256>/<name>` (its place on its host and
/// in the asset cache), and `url` is its host and its path.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HostedFile {
    /// `<sha256>/<name>`.
    pub path: String,
    /// The host and the path.
    pub url: String,
    /// Its size in bytes.
    pub bytes: u32,
    /// Its SHA-256, in hex.
    pub sha256: String,
}

/// `file` at its place on its host: `<host><sha256>/<name>`.
pub fn hosted_file(file: &PinnedFile) -> HostedFile {
    let path = format!("{}/{}", file.sha256, file.name);
    HostedFile {
        url: format!("{}{path}", file.host),
        path,
        bytes: file.bytes,
        sha256: file.sha256.clone(),
    }
}

/// A video of a site: its id, the path of each of its views below its folder (`""` for the
/// player, `"article/"`), and whether it has a Markdown file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteVideo {
    /// The id of the video.
    pub id: String,
    /// The path of each view that is on, below the folder of the video.
    pub views: Vec<String>,
    /// True when the site writes `<video>/index.md`.
    pub markdown: bool,
}

/// What a site is made with besides its videos: the id of the page's build, the ids of the
/// series that have a page, the hosted files that the page can load, and whether the page loads
/// them from the site (`aula-assets/`) or from their hosts.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SiteOptions {
    /// The id of the build of the page (the folder of its entry chunk).
    pub build: String,
    /// The ids of the series with a page of their own (in a library).
    pub series: Vec<String>,
    /// The hosted files that the page can load.
    pub hosted: Vec<PinnedFile>,
    /// True when the page loads the hosted files from the site (`SITE_ASSETS`).
    pub local_assets: bool,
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

/// The paths of a video: the page of each view, in the order of `SiteVideo::views`, and its
/// Markdown file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct VideoPaths {
    /// The id of the video.
    pub id: String,
    /// The page of each view.
    pub views: Vec<PagePath>,
    /// Its Markdown file, when it has one.
    pub markdown: Option<PagePath>,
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
    /// The name of the site bundle at the site root: `bundle-<build>.json`.
    pub bundle: String,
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

/// The file `name` of the folder `folder` (`folder` as written, ending with `/`) below the folder
/// of the id `id`.
fn page(id: &str, folder: &str, name: &str) -> PagePath {
    let depth = 1 + folder.matches('/').count();
    PagePath {
        href: format!(
            "{}/{folder}{}",
            encode_component(id),
            if name == "index.html" { "" } else { name }
        ),
        file: format!("{id}/{folder}{name}"),
        root: "../".repeat(depth),
    }
}

/// The paths of the site of `videos`.
pub fn site_paths(videos: &[SiteVideo], options: &SiteOptions) -> SitePaths {
    let host = |file: &PinnedFile| {
        if options.local_assets {
            PinnedFile { host: SITE_ASSETS.to_owned(), ..file.clone() }
        } else {
            file.clone()
        }
    };
    SitePaths {
        bundle: format!("bundle-{}.json", options.build),
        series: options
            .series
            .iter()
            .map(|id| SeriesPaths { id: id.clone(), page: page(id, "", "index.html") })
            .collect(),
        videos: videos
            .iter()
            .map(|video| VideoPaths {
                id: video.id.clone(),
                views: video.views.iter().map(|view| page(&video.id, view, "index.html")).collect(),
                markdown: video.markdown.then(|| page(&video.id, "", "index.md")),
            })
            .collect(),
        hosted: options.hosted.iter().map(|file| hosted_file(&host(file))).collect(),
    }
}

/// The headers of a page that is cross-origin isolated: `aula web` sends them, and the service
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
        SiteVideo { id: id.into(), views: vec!["".into(), "article/".into()], markdown: true }
    }

    #[test]
    fn the_paths_of_two_videos() {
        let options = SiteOptions {
            build: "0a1b2c3d".into(),
            series: vec![],
            hosted: vec![],
            local_assets: false,
        };
        let paths = site_paths(&[video("start-here"), video("next")], &options);
        assert_eq!(paths.bundle, "bundle-0a1b2c3d.json");
        assert_eq!(paths.videos.len(), 2);
        let first = &paths.videos[0];
        assert_eq!(first.id, "start-here");
        assert_eq!(
            first.views,
            vec![
                PagePath {
                    href: "start-here/".into(),
                    file: "start-here/index.html".into(),
                    root: "../".into()
                },
                PagePath {
                    href: "start-here/article/".into(),
                    file: "start-here/article/index.html".into(),
                    root: "../../".into(),
                },
            ]
        );
        assert_eq!(
            first.markdown,
            Some(PagePath {
                href: "start-here/index.md".into(),
                file: "start-here/index.md".into(),
                root: "../".into()
            })
        );
        assert_eq!(paths.videos[1].views[0].href, "next/");
    }

    #[test]
    fn an_id_with_a_space_and_a_hash_is_encoded_in_a_url_only() {
        let options = SiteOptions {
            build: "1".into(),
            series: vec!["a b#c".into()],
            hosted: vec![],
            local_assets: false,
        };
        let paths = site_paths(&[video("next steps#2")], &options);
        let views = &paths.videos[0].views;
        assert_eq!(views[0].href, "next%20steps%232/");
        assert_eq!(views[0].file, "next steps#2/index.html");
        assert_eq!(views[1].href, "next%20steps%232/article/");
        assert_eq!(
            paths.videos[0].markdown.as_ref().map(|md| md.href.as_str()),
            Some("next%20steps%232/index.md")
        );
        assert_eq!(paths.series[0].page.href, "a%20b%23c/");
        assert_eq!(paths.series[0].page.file, "a b#c/index.html");
    }

    #[test]
    fn the_encoding_is_the_one_of_encode_uri_component() {
        assert_eq!(encode_component("a&b/c?d=é~*'()!"), "a%26b%2Fc%3Fd%3D%C3%A9~*'()!");
    }

    #[test]
    fn a_hosted_file_of_each_kind_is_at_its_sha256_on_its_host_or_in_the_site() {
        let hosted = vec![
            pinned("https://voice.example/v1/", "aula-voice.avw"),
            pinned("https://music.example/", "major-125/a/bass.wav"),
            pinned("https://models.example/spacy/", "tagger_pt.bin"),
        ];
        let public = SiteOptions {
            build: "1".into(),
            series: vec![],
            hosted: hosted.clone(),
            local_assets: false,
        };
        let urls: Vec<String> =
            site_paths(&[], &public).hosted.into_iter().map(|file| file.url).collect();
        assert_eq!(
            urls,
            vec![
                "https://voice.example/v1/ab12/aula-voice.avw",
                "https://music.example/ab12/major-125/a/bass.wav",
                "https://models.example/spacy/ab12/tagger_pt.bin",
            ]
        );
        let local = SiteOptions { local_assets: true, ..public };
        let files = site_paths(&[], &local).hosted;
        assert_eq!(files[0].url, "aula-assets/ab12/aula-voice.avw");
        assert_eq!(files[0].path, "ab12/aula-voice.avw");
        assert_eq!((files[1].bytes, files[1].sha256.as_str()), (3, "ab12"));
    }
}
