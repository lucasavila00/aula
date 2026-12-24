//! The page of a video link: the top bar, and the video in a frame of the media origin.
//!
//! | Link | What it plays |
//! | --- | --- |
//! | `/r/<address>/<video>/` | The published video |
//! | `/r/<address>/@<commit>/<video>/` | The video of the build of a commit |
//!
//! `?t=<seconds>` is the time of the link clock where the video starts (ADR 57). The page gives the frame the
//! chapter and the sentence there, so the video starts at that sentence with each narrator.
//!
//! `/r/<address>/` goes to the page of the project.

use aula_cloud_contract::{VideoPath, VideoPlaylist, VideoProps, VideoQuery};
use aula_git_server::CommitId;
use aula_inertia::{Reply, Request, redirect};

use super::WebApp;
use super::playlist::{bar_of, playlist_href, playlists, shown_build};
use super::view::{View, missing, project_href};
use crate::comments::{Start, sentences_of, start_at};
use crate::grants::frame_url;
use crate::stored::End;

pub async fn video(
    app: WebApp,
    request: Request,
    path: VideoPath,
    query: VideoQuery,
) -> Result<VideoProps, Reply> {
    let no_video = || missing("no video at this link");
    let (address, rest) = path.link.split_once('/').ok_or_else(no_video)?;
    let view = View::of(&app, &request).await?;
    let project = view.project(address).await?;
    let address = &project.address;
    if rest.is_empty() {
        return Err(redirect(project_href(address)));
    }
    let (commit, page) = split(rest);
    let video = page.strip_suffix('/').ok_or_else(no_video)?;
    let build = shown_build(&view, &project, commit.as_ref()).await?;
    let result = app.server.result(&build)?.ok_or_else(no_video)?;
    let End::Passed { videos, snapshot, .. } = result.end else { return Err(no_video()) };
    let site = app.server.site(&build)?.ok_or_else(no_video)?;
    let known = site.video(video).filter(|_| videos.iter().any(|one| one == video));
    let known = known.ok_or_else(no_video)?;
    let playlist = playlists(&site.site).iter().find_map(|series| {
        let at = series.videos.iter().position(|id| id == video)?;
        Some(VideoPlaylist {
            title: series.title.clone(),
            href: playlist_href(address, commit.as_ref(), &series.id),
            position: at + 1,
            count: series.videos.len(),
        })
    });
    let id = build.site.as_deref().unwrap_or_default();
    let spoken = snapshot.videos.iter().find(|one| one.id == video).ok_or_else(no_video)?;
    let bar = bar_of(&view, &project, &build, commit.as_ref());
    // A text that is no time does not count.
    let t = query.t.and_then(|t| t.parse().ok()).filter(|t: &f64| t.is_finite() && *t >= 0.0);
    let start = match t.and_then(|t| start_at(spoken, t)) {
        Some(Start { chapter, sentence: Some(sentence) }) => {
            format!("&chapter={chapter}&sentence={sentence}")
        }
        Some(Start { chapter, sentence: None }) => format!("&chapter={chapter}"),
        None => String::new(),
    };
    let draft = bar.draft.as_ref().map(|_| build.branch.clone());
    Ok(VideoProps {
        address: address.to_string(),
        commit: build.commit.clone(),
        video: video.to_owned(),
        title: known.title.clone(),
        frame: frame_url(&app.server, view.sign_in(), id, &known.page).await? + &start,
        playlist,
        sentences: sentences_of(spoken),
        comments: app
            .server
            .comments_of_video(&project.id, video, &snapshot, draft.as_deref())
            .await?,
        draft,
        bar,
    })
}

/// The commit of a link, and the rest of its path.
fn split(path: &str) -> (Option<CommitId>, &str) {
    let commit = path.strip_prefix('@').and_then(|path| path.split_once('/'));
    commit
        .and_then(|(commit, page)| Some((Some(CommitId::parse(commit)?), page)))
        .unwrap_or((None, path))
}
