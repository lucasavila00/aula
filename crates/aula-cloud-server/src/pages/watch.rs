//! The page of a published video of a public project, for anyone with its link: `/v/<key>`.
//!
//! It never reads who asks, so a signed-in person sees the same page. It has no link to the project, and
//! `Server::opens` (`strangers.rs`) gives it only the one video.

use aula_cloud_contract::{WatchPath, WatchProps};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::view::{bar_of_stranger, missing};
use crate::strangers::{LINKS, Opened};

pub async fn watch(
    app: WebApp,
    _: Request,
    WatchPath { key }: WatchPath,
    (): (),
) -> Result<WatchProps, Reply> {
    let Some(Opened { site, video, .. }) = app.server.opens(&key).await? else {
        return Err(missing("no video at this link"));
    };
    // The site is in the URL, so the player loads each file from one version.
    let frame = format!("{}{LINKS}{key}/{site}/{}", app.server.settings.media.url, video.page);
    Ok(WatchProps {
        bar: bar_of_stranger(&app.server),
        title: video.title,
        description: video.description,
        frame,
    })
}
