//! The page of a published video of a public project, for anyone with its link: `/v/<key>`.
//!
//! It never reads who asks, so a signed-in person sees the same page. The guard gives it the one video that the key
//! opens (`Server::opens`). Only for a listed project, it has the link of the playlist and the next video.

use aula_cloud_contract::{
    KeyFilePath, NextVideo, PageHead, Visibility, WATCH, WATCH_FILE, WatchPath, WatchProps,
};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::playlist::playlist_of;
use super::view::bar_of_stranger;
use crate::strangers::Opened;

pub async fn watch(
    app: WebApp,
    opened: Opened,
    _: Request,
    WatchPath { key }: WatchPath,
    (): (),
) -> Result<WatchProps, Reply> {
    let Opened { project, published, video } = opened;
    // The site is in the URL, so the player loads each file from one version.
    let file = KeyFilePath { key, site: published.id, path: format!("{}/", video.id) };
    let frame = format!("{}{}", app.server.settings.app.url, WATCH_FILE.href(&file));
    let (mut playlist, mut next) = (None, None);
    if project.visibility == Visibility::PublicListed
        && let Some((shown, series)) =
            playlist_of(&published.site.site, &project.address, None, &video.id)
    {
        let mut links = app.server.links_of(&project.id).await?;
        next = series.videos.get(shown.position).and_then(|id| {
            Some(NextVideo {
                title: published.site.video(id)?.title.clone(),
                link: WATCH.href(&links.remove(id)?, &()),
            })
        });
        playlist = Some(shown);
    }
    Ok(WatchProps {
        bar: bar_of_stranger(&app.server),
        head: PageHead { title: video.title, description: video.description },
        frame,
        playlist,
        next,
    })
}
