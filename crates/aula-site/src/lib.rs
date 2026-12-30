//! The files of a site of `aula build`: every file of a site and
//! where its bytes come from, the HTML of each page (its title, its head, its language and its
//! data), the site list (`site-<hash>.json`) and `llms.txt` as text, the Markdown of a video (`markdown`), the paths
//! of the site (the page of each view of each video and of each playlist, the folder of each video), and the hosted files that a site has and the place of each. It also has the music stem library (`stems`). It checks the link ids of the videos (`link_id`). It diffs the snapshots
//! of two builds (`snapshot`), for aula-cloud. It has the modules of a project with the
//! rules of its imports (`modules`). TypeScript has the types of a site and of the modules from this crate (`src/bin/typescript.rs`).
//!
//! It is a separate crate because every file and every path of a site is made here and only here.
//! The CLI reads the built page, gives it here with what its project says (`site_files`), and writes
//! each file of the list; the page reads the paths from the site list and builds
//! none. It also plans the load of a project (`project`), reads the folder of an earlier
//! site (`out::earlier_site`), checks that the project folder and the output folder do not hold each other,
//! and writes the summary line of `aula build`. The `localId` of a video or the `id` of a playlist is percent-encoded
//! in a URL as `encodeURIComponent` does, and stays as written in the name of a file. A page loads
//! the files of the live voice of its language (`aula-voices`) and the stems of its videos: `aula-cdn` gives the
//! URL of each. No drawing code.

mod code;
mod files;
pub mod link_id;
pub mod markdown;
pub mod modules;
pub mod out;
pub mod paths;
pub mod project;
mod site_list;
pub mod snapshot;
mod sounds;
pub mod stems;

use aula_cdn::{HostedFile, SITE_CDN, hosted_file};
use aula_contract::PinnedFile;
pub use code::{BundledContent, BundledFile, NamedFile, named_files};
pub use files::{
    PageData, PageVideo, SavedVideos, SiteContent, SiteFile, SiteFilesOptions, SiteSourceVideo,
    VIDEO_PAGE_MARK, View, content_type, escape_html, site_files,
};
pub use out::SiteRemoval;
pub use site_list::SiteList;
pub use sounds::{SOUNDS_ID, SoundFile, SoundList, sounds_page};

/// What a site is made with besides its videos: the ids of the
/// playlists that have a page, the hosted files that the page can load, and whether the page loads
/// them from the site (`aula-cdn/`) or from their hosts.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SiteOptions {
    /// The ids of the playlists with a page of their own (in a library).
    pub playlists: Vec<String>,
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
pub(crate) struct PagePath {
    /// The URL from the site root.
    pub href: String,
    /// The path of the file from the site root.
    pub file: String,
    /// The site root from the folder of the file.
    pub root: String,
}

/// The paths of a site.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SitePaths {
    /// The page of each playlist.
    pub playlists: Vec<PagePath>,
    /// The page of each view of each video, in the order of `View::ALL`.
    pub videos: Vec<Vec<PagePath>>,
    /// Each hosted file that the page can load, where it loads it from.
    pub hosted: Vec<HostedFile>,
}

/// The bytes that `encodeURIComponent` keeps as they are.
fn unreserved(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte)
}

/// `text` percent-encoded as `encodeURIComponent` does: every UTF-8 byte that is not unreserved
/// is `%XX`.
fn encode_component(text: &str) -> String {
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

/// The paths of the site of the videos with the ids `videos`.
pub(crate) fn site_paths(videos: &[String], options: &SiteOptions) -> SitePaths {
    SitePaths {
        playlists: options.playlists.iter().map(|id| page(id, "")).collect(),
        videos: videos
            .iter()
            .map(|id| View::ALL.iter().map(|view| page(id, view.folder())).collect())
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

#[cfg(test)]
mod tests {
    use super::*;

    fn pinned(host: &str, name: &str) -> PinnedFile {
        PinnedFile { host: host.into(), name: name.into(), bytes: 3, sha256: "ab12".into() }
    }

    #[test]
    fn an_id_with_a_space_and_a_hash_is_encoded_in_a_url_only() {
        let options = SiteOptions {
            playlists: vec!["a b#c".into()],
            hosted: vec![],
            local_assets: false,
            cloud: None,
        };
        let paths = site_paths(&["next steps#2".into()], &options);
        let views = &paths.videos[0];
        assert_eq!(views[0].href, "next%20steps%232/");
        assert_eq!(views[0].file, "next steps#2/index.html");
        assert_eq!(views[1].href, "next%20steps%232/article/");
        assert_eq!(paths.playlists[0].href, "a%20b%23c/");
        assert_eq!(paths.playlists[0].file, "a b#c/index.html");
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
        ];
        let public = SiteOptions {
            playlists: vec![],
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
            ]
        );
        let cloud = SiteOptions { cloud: Some("https://videos.example".into()), ..public.clone() };
        let files = site_paths(&[], &cloud).hosted;
        assert_eq!(files[0].url, "https://videos.example/aula-cdn/v1/aula-voice-ab12.avw");
        assert_eq!(files[1].url, "https://videos.example/aula-cdn/major-125-bass-ab12.wav");
        let local = SiteOptions { local_assets: true, ..cloud };
        let files = site_paths(&[], &local).hosted;
        assert_eq!(files[0].url, "aula-cdn/v1/aula-voice-ab12.avw");
        assert_eq!(files[0].path, "cdn/ab12/aula-voice-ab12.avw");
        assert_eq!(files[0].key, "v1/aula-voice-ab12.avw");
        assert_eq!((files[1].bytes, files[1].sha256.as_str()), (3, "ab12"));
    }
}
