//! The page of a video link: the top bar, and the video in a frame of the media origin.
//!
//! | Link | What it plays |
//! | --- | --- |
//! | `/r/<repository>/<video>/` | The published video |
//! | `/r/<repository>/@<commit>/<video>/` | The video of the build of a commit |
//!
//! `/r/<repository>/` goes to the page of the project.

use aula_cloud_contract::{VideoPath, VideoPlaylist, VideoProps};
use aula_git_server::CommitId;
use aula_inertia::{Reply, Request, redirect};

use super::WebApp;
use super::playlist::{bar_of, playlist_href, playlists, shown_build};
use super::view::{View, missing, project_href};
use crate::grants::frame_url;
use crate::stored::End;

pub async fn video(
    app: WebApp,
    request: Request,
    path: VideoPath,
    (): (),
) -> Result<VideoProps, Reply> {
    let no_video = || missing("no video at this link");
    let (repository, rest) = path.link.split_once('/').ok_or_else(no_video)?;
    let view = View::of(&app, &request).await?;
    let project = view.project(repository)?;
    if rest.is_empty() {
        return Err(redirect(project_href(repository)));
    }
    let (commit, page) = split(rest);
    let video = page.strip_suffix('/').ok_or_else(no_video)?;
    let build = shown_build(&view, &project, commit.as_ref()).await?;
    let result = app.server.result(&build)?.ok_or_else(no_video)?;
    let End::Passed { videos, .. } = result.end else { return Err(no_video()) };
    let site = app.server.site(&build)?.ok_or_else(no_video)?;
    let known = site.video(video).filter(|_| videos.iter().any(|one| one == video));
    let known = known.ok_or_else(no_video)?;
    let playlist = playlists(&site.site).iter().find_map(|series| {
        let at = series.videos.iter().position(|id| id == video)?;
        Some(VideoPlaylist {
            title: series.title.clone(),
            href: playlist_href(repository, commit.as_ref(), &series.id),
            position: at + 1,
            count: series.videos.len(),
        })
    });
    let id = build.site.as_deref().unwrap_or_default();
    Ok(VideoProps {
        bar: bar_of(&view, &project, &build, commit.as_ref()),
        repository: repository.to_owned(),
        title: known.title.clone(),
        frame: frame_url(&app.server, view.sign_in(), id, &known.page).await?,
        playlist,
    })
}

/// The commit of a link, and the rest of its path.
fn split(path: &str) -> (Option<CommitId>, &str) {
    let commit = path.strip_prefix('@').and_then(|path| path.split_once('/'));
    commit
        .and_then(|(commit, page)| Some((Some(CommitId::parse(commit)?), page)))
        .unwrap_or((None, path))
}
