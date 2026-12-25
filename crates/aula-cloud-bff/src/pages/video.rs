//! The page of a video: the top bar, and the video in a frame.
//!
//! | Link | What it plays | Who opens it |
//! | --- | --- | --- |
//! | `/v/<key>` | The published video | A person, and a stranger when the project is public (`strangers.rs`) |
//! | `/projects/<address>/commit/<commit>/videos/<video>` | The video of the build of a commit | A person |
//!
//! A person gets the page of the app, with the comments. A stranger gets a page with its own data type, which has only
//! what anyone can see.
//!
//! `?at=<chapter id>.<number>` is the paragraph where the video starts, and `?at=<chapter id>` is the start of the
//! chapter (ADR 57). The page of a person gives the place to the frame. No page of a stranger has such a link.

use std::collections::HashMap;

use aula_cloud_contract::{
    COMMIT_VIDEO, CommitVideoPath, KeyFilePath, NextVideo, PageHead, SITE_FILE, Share,
    SiteFilePath, VideoProps, VideoQuery, Visibility, WATCH, WATCH_FILE, WatchPath, WatchProps,
};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::projects::{Address, Project, ProjectId};
use aula_contract::SnapshotVideo;
use aula_inertia::{Reply, Request, failure, page_here};
use aula_site::snapshot::paragraph_at;
use axum::http::{HeaderMap, StatusCode};

use super::changes::base_of;
use super::playlist::{bar_of, playlist_of, shown_build};
use super::view::{Passed, View, bar_of_stranger, head, missing};
use super::{Visitor, WebApp};
use crate::answer::Failure;
use crate::comments::{ClosedOf, ClosedPage, DraftSaid, paragraphs_of, takes};
use crate::embed::code;
use crate::levels::Reader;
use crate::server::Server;
use crate::strangers::Opened;

/// The published video of a key.
pub async fn watch(
    app: WebApp,
    visitor: Visitor<Opened>,
    request: Request,
    path: WatchPath,
    query: VideoQuery,
) -> Result<VideoProps, Reply> {
    match visitor {
        Visitor::Stranger(opened) => {
            let page = page_of_stranger(&app.server, path, opened).await?;
            Err(page_here(&request, &page, HeaderMap::new()))
        }
        Visitor::Person(view) => {
            let asked = VideoAt::published(&view.server, &path, view.person.in_web_app()).await?;
            video_page(&view, &asked.ok_or_else(no_video)?, &query, None).await
        }
    }
}

/// The video of the build of a commit.
pub async fn commit_video(
    _: WebApp,
    view: View,
    _: Request,
    path: CommitVideoPath,
    query: VideoQuery,
) -> Result<VideoProps, Reply> {
    let asked = VideoAt::of_commit(&view.server, path, view.person.in_web_app()).await?;
    video_page(&view, &asked.ok_or_else(no_video)?, &query, None).await
}

/// The video of a video link, in a project that the person can read.
pub struct VideoAt {
    pub project: Project,
    /// `None`: the published version.
    pub commit: Option<CommitId>,
    /// The id of the video.
    pub video: String,
}

impl VideoAt {
    /// The video of the link with the path `path`. `None`: it is not a video link, or its key or its project does not
    /// exist for `reader`.
    pub async fn read(server: &Server, path: &str, reader: Reader) -> sqlx::Result<Option<Self>> {
        if let Some(path) = WATCH.read(path) {
            return Self::published(server, &path, reader).await;
        }
        match COMMIT_VIDEO.read(path) {
            Some(path) => Self::of_commit(server, path, reader).await,
            None => Ok(None),
        }
    }

    /// The published video of a key.
    pub async fn published(
        server: &Server,
        path: &WatchPath,
        reader: Reader,
    ) -> sqlx::Result<Option<Self>> {
        let row = sqlx::query!(
            r#"SELECT k.video, a.address AS "address: Address"
               FROM video_keys k JOIN project_addresses a ON a.project = k.project AND a.main
               WHERE k.key = $1"#,
            path.key,
        );
        let Some(row) = row.fetch_optional(&server.store.database).await? else { return Ok(None) };
        let project = server.readable(row.address.as_str(), reader).await?;
        Ok(project.map(|project| Self { project, commit: None, video: row.video }))
    }

    /// The video of the build of a commit.
    pub async fn of_commit(
        server: &Server,
        path: CommitVideoPath,
        reader: Reader,
    ) -> sqlx::Result<Option<Self>> {
        let CommitVideoPath { address, commit, video } = path;
        let Some(commit) = CommitId::parse(&commit) else { return Ok(None) };
        let project = server.readable(&address, reader).await?;
        Ok(project.map(|project| Self { project, commit: Some(commit), video }))
    }
}

/// The links of the published videos of a project. Nothing else makes the link of a published video.
pub struct Links {
    app: String,
    /// By the id of the video.
    paths: HashMap<String, WatchPath>,
}

impl Links {
    /// The path of the page of the published video `video`.
    pub fn href(&self, video: &str) -> Result<String, Failure> {
        Ok(WATCH.href(self.path(video)?, &VideoQuery { at: None }))
    }

    /// The link of the published video `video`.
    pub fn link(&self, video: &str) -> Result<String, Failure> {
        Ok(format!("{}{}", self.app, self.href(video)?))
    }

    /// The transaction that publishes a version makes the keys of its videos, so a published video has one.
    fn path(&self, video: &str) -> Result<&WatchPath, Failure> {
        let path = self.paths.get(video);
        path.ok_or_else(|| format!("the published video {video} has no key").into())
    }
}

impl Server {
    /// The links of the published videos of a project.
    pub async fn links_of(&self, project: &ProjectId) -> sqlx::Result<Links> {
        let rows =
            sqlx::query!("SELECT video, key FROM video_keys WHERE project = $1", project.key());
        let rows = rows.fetch_all(&self.store.database).await?.into_iter();
        let paths = rows.map(|row| (row.video, WatchPath { key: row.key })).collect();
        Ok(Links { app: self.settings.app_url.url.clone(), paths })
    }

    /// The link of the video `video` of the build of a commit.
    pub fn commit_link(&self, address: &Address, commit: &str, video: &str) -> String {
        format!("{}{}", self.settings.app_url.url, commit_href(address, commit, video))
    }
}

/// The path of the page of the video `video` of the build of a commit.
fn commit_href(address: &Address, commit: &str, video: &str) -> String {
    let (address, commit) = (address.to_string(), commit.to_owned());
    let path = CommitVideoPath { address, commit, video: video.to_owned() };
    COMMIT_VIDEO.href(&path, &VideoQuery { at: None })
}

pub fn no_video() -> Reply {
    missing("no video at this link")
}

/// The page of a stranger: the one video that the key opens. Only for a listed project, it has the link of the playlist
/// and the next video.
async fn page_of_stranger(
    server: &Server,
    WatchPath { key }: WatchPath,
    opened: Opened,
) -> Result<WatchProps, Failure> {
    let Opened { project, address, visibility, site, video } = opened;
    // The site is in the URL, so the player loads each file from one version.
    let file = KeyFilePath { key, site: site.clone(), path: format!("{}/", video.id) };
    let frame = format!("{}{}", server.settings.app_url.url, WATCH_FILE.href(&file));
    let (mut playlist, mut next) = (None, None);
    if visibility == Visibility::PublicListed
        && let Some(site) = server.site(&site).await?
        && let Some((shown, of)) = playlist_of(&site.site, &address, None, &video.id)
    {
        let after = of.videos.get(shown.position).and_then(|id| site.video(id));
        if let Some(after) = after {
            let link = server.links_of(&project).await?.href(&after.id)?;
            next = Some(NextVideo { title: after.title.clone(), link });
        }
        playlist = Some(shown);
    }
    Ok(WatchProps {
        bar: bar_of_stranger(server),
        head: PageHead { title: video.title, description: video.description },
        frame,
        playlist,
        next,
    })
}

/// The page of a person, with the page `shown` of its closed comments.
pub async fn video_page(
    view: &View,
    asked: &VideoAt,
    query: &VideoQuery,
    shown: Option<ClosedPage<'_>>,
) -> Result<VideoProps, Reply> {
    let server = &view.server;
    let VideoAt { project, commit, video } = asked;
    let address = &project.address;
    let Passed { build, id, site } = shown_build(view, project, commit.as_ref()).await?;
    let known = site.video(video).ok_or_else(no_video)?;
    let said = server.store.said_video(&id, video).await?.ok_or_else(no_video)?;
    let playlist = playlist_of(&site.site, address, commit.as_ref(), video);
    let spoken = said.video(video).ok_or_else(no_video)?;
    let bar = bar_of(view, project, &build, commit.as_ref()).await?;
    // A place that the video does not have does not count.
    let start = query.at.as_ref().and_then(|at| start_of(spoken.video, at)).unwrap_or_default();
    let page = SiteFilePath { site: id, path: format!("{video}/") };
    let row = match commit {
        Some(_) => server.store.draft(&project.id, &build.branch).await?,
        None => None,
    };
    let takes_comment = takes(project, row.as_ref()).writes();
    let draft = row.as_ref().map(|draft| draft.branch.clone());
    let threads = match &draft {
        Some(branch) => server.threads(&project.id, branch).await?,
        None => Vec::new(),
    };
    let (comments, draft_comments) = match (&draft, commit) {
        (Some(branch), Some(commit)) => {
            let versions = server.store.versions(&project.id).await?;
            let base = base_of(server, project, &versions, commit).await?;
            let published = match versions.first() {
                Some(main) => server.said_video(&project.id, main.commit.as_str(), video).await?,
                None => None,
            };
            let version = row.and_then(|draft| draft.version).map(|(_, commit)| commit);
            let before = &server.before(project, &base, published, Some(video)).await?;
            let of =
                DraftSaid { branch, commit, version: version.as_ref(), said: Some(&said), before };
            (Vec::new(), server.draft_comments(project, &of, Some(video)).await?)
        }
        _ => (server.comments_of_video(&project.id, video, &said).await?, Vec::new()),
    };
    let closed =
        server.closed_comments(project, ClosedOf::Video(video), Some(&said), shown).await?;
    let closed = closed.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let (link, share) = match commit {
        Some(commit) => (commit_href(address, commit.as_str(), video), None),
        None => {
            let links = server.links_of(&project.id).await?;
            let open = project.archived.is_none();
            let share = open.then(|| share_of(server, project, &links, video, &known.title));
            (links.href(video)?, share.transpose()?)
        }
    };
    Ok(VideoProps {
        head: head(&[&known.title, &project.name]),
        address: address.to_string(),
        commit: build.commit.clone(),
        video: video.clone(),
        title: known.title.clone(),
        frame: format!("{}{}{start}", server.settings.app_url.url, SITE_FILE.href(&page)),
        playlist: playlist.map(|(playlist, _)| playlist),
        share,
        paragraphs: paragraphs_of(spoken),
        comments,
        draft_comments,
        closed,
        link,
        threads,
        takes_comment,
        draft,
        bar,
    })
}

/// The link of the published video `video` for the dialog **Share**: the same for each visibility. The player for a page
/// of another site opens only when the project is public.
fn share_of(
    server: &Server,
    project: &Project,
    links: &Links,
    video: &str,
    title: &str,
) -> Result<Share, Failure> {
    let visibility = project.visibility;
    let embed = match visibility {
        Visibility::Private => None,
        Visibility::PublicUnlisted | Visibility::PublicListed => {
            Some(code(server, links.path(video)?, title))
        }
    };
    Ok(Share { link: links.link(video)?, embed, visibility })
}

/// The place `at` of a link in the URL of the frame (docs/contracts/build-play.md). `None`: `video` does not
/// have it.
fn start_of(video: &SnapshotVideo, at: &str) -> Option<String> {
    let (id, number) = at.split_once('.').map_or((at, None), |(id, number)| (id, Some(number)));
    let chapter = video.chapters.iter().position(|chapter| chapter.id == id)? + 1;
    let Some(number) = number else { return Some(format!("?chapterNumber={chapter}")) };
    let number = number.parse().ok()?;
    paragraph_at(video, id, number).map(|_| format!("?chapterNumber={chapter}&paragraph={number}"))
}
