//! The page of a video link: the top bar, and the video in a frame.
//!
//! | Link | What it plays |
//! | --- | --- |
//! | `/r/<address>/<video>/` | The published video |
//! | `/r/<address>/@<commit>/<video>/` | The video of the build of a commit |
//!
//! `?at=<chapter id>.<number>` is the sentence where the video starts, and `?at=<chapter id>` is the start of the
//! chapter (ADR 57). The page gives the place to the frame.

use aula_cloud_contract::{
    COMMIT_VIDEO, CommitVideoPath, SITE_FILE, Share, SiteFilePath, VIDEO, VideoPath, VideoProps,
    VideoQuery, Visibility, WATCH,
};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::projects::{Owner, Project};
use aula_contract::SnapshotVideo;
use aula_inertia::{Reply, Request, failure};
use aula_site::snapshot::paragraph_at;
use axum::http::StatusCode;

use super::WebApp;
use super::changes::base_of;
use super::playlist::{bar_of, playlist_of, shown_build};
use super::view::{Passed, View, head, missing, video_href};
use crate::answer::Failure;
use crate::comments::{ClosedOf, ClosedPage, DraftSaid, sentences_of};
use crate::embed::code;
use crate::projects::Closed;
use crate::server::Server;

/// The published video.
pub async fn video(
    _: WebApp,
    view: View,
    _: Request,
    path: VideoPath,
    query: VideoQuery,
) -> Result<VideoProps, Reply> {
    let VideoPath { address, video } = path;
    page(&view, VideoAt { address, commit: None, video }, &query).await
}

/// The video of the build of a commit.
pub async fn commit_video(
    _: WebApp,
    view: View,
    _: Request,
    path: CommitVideoPath,
    query: VideoQuery,
) -> Result<VideoProps, Reply> {
    let CommitVideoPath { address, commit, video } = path;
    let commit = Some(CommitId::parse(&commit).ok_or_else(no_video)?);
    page(&view, VideoAt { address, commit, video }, &query).await
}

async fn page(view: &View, asked: VideoAt, query: &VideoQuery) -> Result<VideoProps, Reply> {
    let VideoAt { address, .. } = &asked;
    // A person can have the link from before the archive, so the page says why it does not open.
    if view.server.readable(address, view.person.in_web_app()).await?.is_none()
        && matches!(view.server.store.owner(address).await?, Some(Owner::Archived(_)))
    {
        return Err(missing(Closed::Archived.why(address)));
    }
    video_page(view, &asked, query, None).await
}

/// The video of a video link.
pub struct VideoAt {
    /// An address of the project.
    pub address: String,
    /// `None`: the published version.
    pub commit: Option<CommitId>,
    /// The id of the video.
    pub video: String,
}

impl VideoAt {
    /// The video of the link with the path `path`, or `None` when it is not a video link.
    pub fn read(path: &str) -> Option<Self> {
        if let Some(VideoPath { address, video }) = VIDEO.read(path) {
            return Some(Self { address, commit: None, video });
        }
        let CommitVideoPath { address, commit, video } = COMMIT_VIDEO.read(path)?;
        Some(Self { address, commit: Some(CommitId::parse(&commit)?), video })
    }
}

pub fn no_video() -> Reply {
    missing("no video at this link")
}

/// The page of a video, with the page `shown` of its closed comments.
pub async fn video_page(
    view: &View,
    asked: &VideoAt,
    query: &VideoQuery,
    shown: Option<ClosedPage<'_>>,
) -> Result<VideoProps, Reply> {
    let server = &view.server;
    let VideoAt { commit, video, .. } = asked;
    let project = view.project(&asked.address).await?;
    let address = &project.address;
    let Passed { build, id, site } = shown_build(view, &project, commit.as_ref()).await?;
    let known = site.video(video).ok_or_else(no_video)?;
    let said = server.store.said_video(&id, video).await?.ok_or_else(no_video)?;
    let playlist = playlist_of(&site.site, address, commit.as_ref(), video);
    let spoken = said.video(video).ok_or_else(no_video)?;
    let bar = bar_of(view, &project, &build, commit.as_ref()).await?;
    // A place that the video does not have does not count.
    let start = query.at.as_ref().and_then(|at| start_of(spoken.video, at)).unwrap_or_default();
    let page = SiteFilePath { site: id, path: format!("{video}/") };
    let draft = bar.draft.as_ref().map(|_| build.branch.clone());
    let threads = match &draft {
        Some(branch) => server.threads(&project.id, branch).await?,
        None => Vec::new(),
    };
    let (comments, draft_comments) = match (&draft, commit) {
        (Some(branch), Some(commit)) => {
            let versions = server.store.versions(&project.id).await?;
            let base = base_of(server, &project, &versions, commit).await?;
            let published = match versions.first() {
                Some(main) => server.said_video(&project.id, main.commit.as_str(), video).await?,
                None => None,
            };
            let row = server.store.draft(&project.id, branch).await?;
            let version = row.and_then(|draft| draft.version).map(|(_, commit)| commit);
            let before = &server.before(&project, &base, published, Some(video)).await?;
            let of =
                DraftSaid { branch, commit, version: version.as_ref(), said: Some(&said), before };
            (Vec::new(), server.draft_comments(&project, &of, Some(video)).await?)
        }
        _ => (server.comments_of_video(&project.id, video, &said).await?, Vec::new()),
    };
    let closed =
        server.closed_comments(&project, ClosedOf::Video(video), Some(&said), shown).await?;
    let closed = closed.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let share = match commit {
        Some(_) => None,
        None if project.archived.is_some() => None,
        None => Some(share_of(server, &project, video, &known.title).await?),
    };
    Ok(VideoProps {
        head: head(&[&known.title, &project.name]),
        address: address.to_string(),
        commit: build.commit.clone(),
        video: video.clone(),
        title: known.title.clone(),
        frame: format!("{}{}{start}", server.settings.app.url, SITE_FILE.href(&page)),
        playlist: playlist.map(|(playlist, _)| playlist),
        share,
        sentences: sentences_of(spoken),
        comments,
        draft_comments,
        closed,
        link: video_href(address, commit.as_ref().map(CommitId::as_str), video),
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
            let url = format!("{}{}", server.settings.app.url, WATCH.href(&link, &()));
            (url, Some(code(server, &link, title)))
        }
    };
    Ok(Share { link, embed, visibility })
}

/// The place `at` of a link in the URL of the frame (docs/contracts/build-play.md). `None`: `video` does not
/// have it.
fn start_of(video: &SnapshotVideo, at: &str) -> Option<String> {
    let (id, number) = at.split_once('.').map_or((at, None), |(id, number)| (id, Some(number)));
    let chapter = video.chapters.iter().position(|chapter| chapter.id == id)? + 1;
    let Some(number) = number else { return Some(format!("?chapterNumber={chapter}")) };
    let number = number.parse().ok()?;
    paragraph_at(video, id, number).map(|_| format!("?chapterNumber={chapter}&sentence={number}"))
}
