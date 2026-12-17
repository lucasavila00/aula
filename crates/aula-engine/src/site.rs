//! The `site` interface: the paths of a site (crates/aula-site). This file only converts types;
//! the crate has all the logic.

use crate::Component;
use crate::bindings::exports::aula::engine::site::{
    Guest, HostedFile, PagePath, Paths, PinnedFile, SeriesPaths, SiteOptions, SiteVideo, VideoPaths,
};

fn pinned(file: PinnedFile) -> aula_site::PinnedFile {
    aula_site::PinnedFile {
        host: file.host,
        name: file.name,
        bytes: file.bytes,
        sha256: file.sha256,
    }
}

fn hosted(file: aula_site::HostedFile) -> HostedFile {
    HostedFile { path: file.path, url: file.url, bytes: file.bytes, sha256: file.sha256 }
}

fn page(page: aula_site::PagePath) -> PagePath {
    PagePath { href: page.href, file: page.file, root: page.root }
}

impl Guest for Component {
    fn site_paths(videos: Vec<SiteVideo>, options: SiteOptions) -> Paths {
        let videos: Vec<aula_site::SiteVideo> = videos
            .into_iter()
            .map(|video| aula_site::SiteVideo {
                id: video.id,
                views: video.views,
                markdown: video.markdown,
            })
            .collect();
        let options = aula_site::SiteOptions {
            build: options.build,
            series: options.series,
            hosted: options.hosted.into_iter().map(pinned).collect(),
            local_assets: options.local_assets,
        };
        let paths = aula_site::site_paths(&videos, &options);
        Paths {
            bundle: paths.bundle,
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
                    markdown: video.markdown.map(page),
                })
                .collect(),
            hosted: paths.hosted.into_iter().map(hosted).collect(),
        }
    }

    fn hosted_files(files: Vec<PinnedFile>) -> Vec<HostedFile> {
        files.into_iter().map(|file| hosted(aula_site::hosted_file(&pinned(file)))).collect()
    }

    fn isolation_headers() -> Vec<(String, String)> {
        aula_site::isolation_headers()
    }
}
