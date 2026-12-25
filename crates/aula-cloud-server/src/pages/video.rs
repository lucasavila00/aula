//! The page of a video link: the top bar, and the video in a frame of the media origin.
//!
//! | Link | What it plays |
//! | --- | --- |
//! | `/r/<address>/<video>/` | The published video |
//! | `/r/<address>/@<commit>/<video>/` | The video of the build of a commit |
//!
//! `?at=<chapter id>.<number>` is the sentence where the video starts, and `?at=<chapter id>` is the start of the
//! chapter (ADR 57). The page gives the place to the frame.
//!
//! `/r/<address>/` goes to the page of the project.

use aula_cloud_contract::{Share, VideoPath, VideoProps, VideoQuery, Visibility};
use aula_contract::SnapshotVideo;
use aula_git_server::CommitId;
use aula_inertia::{Reply, Request, failure, redirect};
use aula_site::snapshot::paragraph_at;
use axum::http::StatusCode;

use super::WebApp;
use super::changes::base_of;
use super::playlist::{bar_of, playlist_of, shown_build};
use super::view::{Passed, Project, View, missing, project_href};
use crate::answer::Failure;
use crate::comments::{ClosedOf, ClosedPage, DraftSaid, sentences_of};
use crate::embed::code;
use crate::grants::frame_url;
use crate::server::Server;

pub async fn video(
    app: WebApp,
    request: Request,
    path: VideoPath,
    query: VideoQuery,
) -> Result<VideoProps, Reply> {
    video_page(&View::of(&app, &request).await?, &path, query, None).await
}

/// The page of a video, with the page `shown` of its closed comments.
pub async fn video_page(
    view: &View,
    path: &VideoPath,
    query: VideoQuery,
    shown: Option<ClosedPage<'_>>,
) -> Result<VideoProps, Reply> {
    let server = &view.server;
    let no_video = || missing("no video at this link");
    let (address, rest) = path.link.split_once('/').ok_or_else(no_video)?;
    let project = view.project(address).await?;
    let address = &project.address;
    if rest.is_empty() {
        return Err(redirect(project_href(address)));
    }
    let (commit, page) = split(rest);
    let video = page.strip_suffix('/').ok_or_else(no_video)?;
    let Passed { build, id, site } = shown_build(view, &project, commit.as_ref()).await?;
    let known = site.video(video).ok_or_else(no_video)?;
    let said = server.said_of(Some(&build))?.ok_or_else(no_video)?;
    let playlist = playlist_of(&site.site, address, commit.as_ref(), video);
    let spoken = said.video(video).ok_or_else(no_video)?;
    let bar = bar_of(view, &project, &build, commit.as_ref());
    // A place that the video does not have does not count.
    let start = query.at.and_then(|at| start_of(spoken.video, &at)).unwrap_or_default();
    let draft = bar.draft.as_ref().map(|_| build.branch.clone());
    let threads = match &draft {
        Some(branch) => server.threads(&project.id, branch).await?,
        None => Vec::new(),
    };
    let (comments, draft_comments) = match (&draft, &commit) {
        (Some(branch), Some(commit)) => {
            let versions = project.versions()?;
            let base = base_of(&project, &versions, commit)?;
            let published = match project.refs.main() {
                Some(main) => server.said(&project.id, main.as_str()).await?,
                None => None,
            };
            let before = &server.before(&project, &base, published).await?;
            let of = DraftSaid { branch, commit, versions: &versions, said: Some(&said), before };
            (Vec::new(), server.draft_comments(&project, &of, Some(video)).await?)
        }
        _ => (server.comments_of_video(&project.id, video, &said).await?, Vec::new()),
    };
    let closed =
        server.closed_comments(&project, ClosedOf::Video(video), Some(&said), shown).await?;
    let closed = closed.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let share = match commit {
        Some(_) => None,
        None if project.archived => None,
        None => Some(share_of(server, &project, video, &known.title).await?),
    };
    Ok(VideoProps {
        address: address.to_string(),
        commit: build.commit.clone(),
        video: video.to_owned(),
        title: known.title.clone(),
        frame: frame_url(server, view.person.sign_in, &id, &known.page).await? + &start,
        playlist: playlist.map(|(playlist, _)| playlist),
        share,
        sentences: sentences_of(spoken),
        comments,
        draft_comments,
        closed,
        link: path.link.clone(),
        threads,
        draft,
        bar,
    })
}

/// The link of the published video `video`, and the code of its player, for the dialog **Share**.
async fn share_of(
    server: &Server,
    project: &Project,
    video: &str,
    title: &str,
) -> Result<Share, Failure> {
    let visibility = project.visibility;
    let (link, embed) = match visibility {
        Visibility::Private => (server.video_link(&project.address, None, video), None),
        Visibility::PublicUnlisted | Visibility::PublicListed => {
            let link = server.links_of(&project.id).await?.remove(video);
            let link = link.ok_or_else(|| format!("the published video {video} has no key"))?;
            (format!("{}{link}", server.settings.app.url), Some(code(server, &link, title)))
        }
    };
    Ok(Share { link, embed, visibility })
}

/// The place `at` of a link in the URL of the frame (docs/contracts/build-play.md). `None`: `video` does not
/// have it.
fn start_of(video: &SnapshotVideo, at: &str) -> Option<String> {
    let (id, number) = at.split_once('.').map_or((at, None), |(id, number)| (id, Some(number)));
    let chapter = video.chapters.iter().position(|chapter| chapter.id == id)? + 1;
    let Some(number) = number else { return Some(format!("&chapterNumber={chapter}")) };
    let number = number.parse().ok()?;
    paragraph_at(video, id, number).map(|_| format!("&chapterNumber={chapter}&sentence={number}"))
}

/// The commit of a link, and the rest of its path.
fn split(path: &str) -> (Option<CommitId>, &str) {
    let commit = path.strip_prefix('@').and_then(|path| path.split_once('/'));
    commit
        .and_then(|(commit, page)| Some((Some(CommitId::parse(commit)?), page)))
        .unwrap_or((None, path))
}
