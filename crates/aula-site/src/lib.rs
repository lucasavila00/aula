//! # What it is
//!
//! The files of the site of `aula build`: the list of all of them with where the bytes of each one come from, the text of each page,
//! and the path of each page. It is a static site generator with one template, and it does no I/O.
//!
//! Each file and each path of a site is made here and only here. The page reads the paths from the site list and builds none.
//!
//! # What it refuses
//!
//! - **A fact that the `aula.json` has.** The caller gives the `aula.json`, so the title and the chapters of a video, and the
//!   install that has the hosted files, are not arguments. With two sources, a page could show another title than the project has.
//! - **The files on the disk.** It says which files of an earlier site to remove. The caller lists the folder, removes and writes.
//! - **A rule of the command.** Where the output folder can be, and the summary line, look right here because they are about a site.
//!   But only `aula build` and `aula build-cloud` have an output folder and a terminal: `aula-runtime` has them.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `site_files`, with `SiteSourceVideo` and `SiteFilesOptions` | All the files of a site, from the `aula.json`, the videos and the built page | The build of Hugo or of Astro |
//! | `SiteOutputFile`, `SiteContent` | A file of the list: its path, and its text or where its bytes come from | |
//! | `PageData`, `PageFile`, `SiteList` | What a page reads: the data in its HTML, and the site list (`site-<hash>.json`). The program of this crate writes the types as TypeScript | |
//! | `ViewName`, `VIDEO_PAGE_MARK` | The views of a video, with the folder of each one, and the mark of the pages that play a video. TypeScript reads the two | |
//! | `BedMix` | The mix of the music, with aula's own as `DEFAULT`. A page whose browser speaks mixes the music itself, and its viewer can change the mix. TypeScript reads the two | |
//! | `video_page` | The video and the view of a path. The server of aula-cloud has its pages at the same paths | The router of a web server |
//! | `video_markdown` | The Markdown of a video, which is next to its page | |
//! | `earlier_site`, `is_list_name`, `SiteRemoval` | What to remove from the output folder before a new site | |
//! | `content_type` | The media type of a file of a site, by its extension | The crate `mime_guess` |
//!
//! The `localId` of a video and the `id` of a playlist are percent-encoded in a URL as `encodeURIComponent` does, and stay as
//! written in the name of a file.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Read and write the files, and check the output folder | `aula-runtime` |
//! | Check the `aula.json` | `aula-contract` reads it, and `aula-check` has the rules |
//! | Make the scenes, the sounds and the times of a video | `aula-runtime` |
//! | Build the page and the player | The package `@beff/aula-player` |
//! | The files of the live voice of a language, and those of the instruments | `aula-voices`, and `library` of `aula-sound` |
//! | The URL of a file of aula's host | `aula-cdn` |
//! | The pages of aula-cloud | `aula-cloud-bff` |

mod code;
mod files;
mod markdown;
mod out;
mod site_list;

use aula_cdn::{Pin, hosted_file};
pub use files::{
    PageData, PageFile, SiteContent, SiteFilesOptions, SiteOutputFile, SiteSourceVideo,
    VIDEO_PAGE_MARK, ViewName, content_type, site_files,
};
pub use markdown::video as video_markdown;
pub use out::{SiteRemoval, earlier_site, is_list_name};
pub use site_list::{BedMix, SiteList};

/// What a site is made with besides its videos: the ids of the
/// playlists that have a page, the hosted files that the page can load, and whether the page loads
/// them from the site (`aula-cdn/`) or from a host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SiteOptions {
    /// The ids of the playlists with a page of their own (in a library).
    pub playlists: Vec<String>,
    /// The hosted files that the page can load.
    pub hosted: Vec<Pin>,
    /// True when the page loads the hosted files from the site.
    pub local_assets: bool,
    /// The aula-cloud install that the page loads the hosted files from when they are not in the
    /// site (the `cloud` field of `aula.json`); none: aula's host.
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
    /// The page of each view of each video, in the order of `ViewName::ALL`.
    pub videos: Vec<Vec<PagePath>>,
    /// Each hosted file that the page can load, where it loads it from.
    pub hosted: Vec<PageFile>,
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

/// The `localId` and the view of the video whose page is at `path`: the URL of the page from the site root, decoded.
pub fn video_page(path: &str) -> Option<(&str, ViewName)> {
    ViewName::ALL.into_iter().find_map(|view| {
        let video = path.strip_suffix(view.folder())?.strip_suffix('/')?;
        (!video.contains('/')).then_some((video, view))
    })
}

/// The paths of the site of the videos with the ids `videos`.
pub(crate) fn site_paths(videos: &[String], options: &SiteOptions) -> SitePaths {
    SitePaths {
        playlists: options.playlists.iter().map(|id| page(id, "")).collect(),
        videos: videos
            .iter()
            .map(|id| ViewName::ALL.iter().map(|view| page(id, view.folder())).collect())
            .collect(),
        hosted: options
            .hosted
            .iter()
            .map(|file| {
                let hosted = hosted_file(file, options.cloud.as_deref());
                let url = if options.local_assets { hosted.site_path() } else { hosted.url() };
                PageFile { url, sha256: hosted.sha256 }
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn the_page_of_each_view_gives_its_video_and_its_view() {
        for view in ViewName::ALL {
            let path = page("next", view.folder()).href;
            assert_eq!(video_page(&path), Some(("next", view)));
        }
        for path in ["next", "next/article", "next/aula-mix/", "next/slides/article/", "a/next/"] {
            assert_eq!(video_page(path), None, "{path}");
        }
    }

    #[test]
    fn the_encoding_is_the_one_of_encode_uri_component() {
        assert_eq!(encode_component("a&b/c?d=é~*'()!"), "a%26b%2Fc%3Fd%3D%C3%A9~*'()!");
    }

    #[test]
    fn a_page_loads_a_hosted_file_from_aulas_host_from_the_install_or_from_the_site() {
        let voice = Pin { key: "v1/aula-voice-ab12.avw", bytes: 3, sha256: "ab12" };
        let public = SiteOptions {
            playlists: vec![],
            hosted: vec![voice],
            local_assets: false,
            cloud: None,
        };
        let cloud = SiteOptions { cloud: Some("https://videos.example".into()), ..public.clone() };
        let local = SiteOptions { local_assets: true, ..cloud.clone() };
        let origin = aula_cdn::HOSTED_ORIGIN;
        for (options, url) in [
            (public, &*format!("{origin}/aula-cdn/v1/aula-voice-ab12.avw")),
            (cloud, "https://videos.example/aula-cdn/v1/aula-voice-ab12.avw"),
            (local, "aula-cdn/v1/aula-voice-ab12.avw"),
        ] {
            let file = PageFile { url: url.into(), sha256: "ab12".into() };
            assert_eq!(site_paths(&[], &options).hosted, [file]);
        }
    }
}
