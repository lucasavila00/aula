//! The page of a published video of a public project, for anyone with its link: `/v/<key>`.
//!
//! It never reads who asks, so a signed-in person sees the same page. `Server::opens` (`strangers.rs`) gives it the
//! one video. Only for a listed project, it has the link of the playlist and the next video.

use aula_cloud_contract::{NextVideo, PageHead, Visibility, WatchPath, WatchProps};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::playlist::playlist_of;
use super::view::{bar_of_stranger, missing};
use crate::strangers::{LINKS, Opened};

pub async fn watch(
    app: WebApp,
    _: Request,
    WatchPath { key }: WatchPath,
    (): (),
) -> Result<WatchProps, Reply> {
    let Some(Opened { project, published, video }) = app.server.opens(&key).await? else {
        return Err(missing("no video at this link"));
    };
    // The site is in the URL, so the player loads each file from one version.
    let frame =
        format!("{}{LINKS}{key}/{}/{}", app.server.settings.media.url, published.id, video.page);
    let (mut playlist, mut next) = (None, None);
    if project.visibility == Visibility::PublicListed
        && let Some((shown, series)) =
            playlist_of(&published.site.site, &project.address, None, &video.id)
    {
        let mut links = app.server.links_of(&project.id).await?;
        next = series.videos.get(shown.position).and_then(|id| {
            Some(NextVideo {
                title: published.site.video(id)?.title.clone(),
                link: links.remove(id)?,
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
