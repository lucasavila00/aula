//! The page of a video: the top bar, and the video in a frame.
//!
//! | Link | What it plays | Who opens it |
//! | --- | --- | --- |
//! | `/<org>/v/<link id>` | The published video | A person, and a stranger when the project is public (`strangers.rs`) |
//! | `/<org>/projects/<address>/commit/<commit>/videos/<video>` | The video of the build of a commit | A person |
//!
//! A person gets the page of the app, with the issues. A stranger gets a page with its own data type, which has only
//! what anyone can see.
//!
//! `?at=<chapter id>.<number>` is the paragraph where the video starts, and `?at=<chapter id>` is the start of the
//! chapter (ADR 57). The page of a person gives the place to the frame. No page of a stranger has such a link.

use aula_cloud_contract::{
    COMMIT_VIDEO, CommitVideoPath, LinkFilePath, NextVideo, PageHead, ProjectPath, SITE_FILE,
    Share, SiteFilePath, VideoProps, VideoQuery, Visibility, WATCH, WATCH_FILE, WatchPath,
    WatchProps,
};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::projects::{Address, Project, ProjectId};
use aula_contract::{SiteVideo, SnapshotVideo};
use aula_inertia::{Reply, Request, failure, page_here};
use aula_site::snapshot::paragraph_at;
use axum::http::{HeaderMap, StatusCode};

use super::changes::base_of;
use super::playlist::{bar_of, playlist_of, shown_build};
use super::view::{Passed, View, bar_of_stranger, missing, page_head, path_of};
use super::{Stranger, Visitor, WebApp};
use crate::answer::Failure;
use crate::embed::code;
use crate::issues::{ClosedPage, DraftSaid, paragraphs_of, takes};
use crate::levels::Reader;
use crate::server::Server;
use crate::strangers::Opened;

/// The published video of a link id.
pub async fn watch(
    app: WebApp,
    visitor: Visitor<Opened>,
    request: Request,
    path: WatchPath,
    query: VideoQuery,
) -> Result<VideoProps, Reply> {
    match visitor {
        Visitor::Stranger(stranger, opened) => {
            let page = page_of_stranger(&app.server, &stranger, path, opened).await?;
            Err(page_here(&request, &page, HeaderMap::new()))
        }
        Visitor::Person(view) => {
            let asked = VideoAt::published(&view.server, &path, &view.member.in_web_app()).await?;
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
    let asked = VideoAt::of_commit(&view.server, path, &view.member.in_web_app()).await?;
    video_page(&view, &asked.ok_or_else(no_video)?, &query, None).await
}

/// The video of a video link, in a project that the person can read.
pub struct VideoAt {
    pub project: Project,
    /// `None`: the published version.
    pub commit: Option<CommitId>,
    /// The id of the video.
    pub video: String,
    /// The path of its page, at the main address of the project.
    pub href: String,
}

/// The path of a video link.
pub enum VideoLink {
    Published(WatchPath),
    OfCommit(CommitVideoPath),
}

impl VideoLink {
    /// `None`: `path` is not that of a video link.
    pub fn read(path: &str) -> Option<Self> {
        let published = WATCH.read(path).map(Self::Published);
        published.or_else(|| COMMIT_VIDEO.read(path).map(Self::OfCommit))
    }

    /// The address of the organization.
    pub fn org(&self) -> &str {
        match self {
            Self::Published(path) => &path.org,
            Self::OfCommit(path) => &path.org,
        }
    }
}

impl VideoAt {
    /// The video of a link of the organization of `reader`. `None`: its link id or its project does not exist for `reader`.
    pub async fn read(
        server: &Server,
        link: VideoLink,
        reader: &Reader,
    ) -> Result<Option<Self>, Failure> {
        Ok(match link {
            VideoLink::Published(path) => Self::published(server, &path, reader).await?,
            VideoLink::OfCommit(path) => Self::of_commit(server, path, reader).await?,
        })
    }

    /// The published video of a link id.
    pub async fn published(
        server: &Server,
        path: &WatchPath,
        reader: &Reader,
    ) -> Result<Option<Self>, Failure> {
        let row = sqlx::query!(
            r#"SELECT l.project AS "project: ProjectId", a.address AS "address: Address"
               FROM link_ids l
               JOIN project_addresses a ON a.project = l.project AND a.main
               WHERE l.org = $1 AND l.link_id = $2"#,
            reader.org().key(),
            path.link_id,
        );
        let Some(row) = row.fetch_optional(&server.store.database).await? else { return Ok(None) };
        let published = server.video_of_link(&row.project, &path.link_id).await?;
        let Some((_, video)) = published else { return Ok(None) };
        let project = server.readable(row.address.as_str(), reader).await?;
        Ok(project.map(|project| {
            let href = watch_href(&project, &path.link_id);
            Self { project, commit: None, video: video.id, href }
        }))
    }

    /// The video of the build of a commit.
    pub async fn of_commit(
        server: &Server,
        path: CommitVideoPath,
        reader: &Reader,
    ) -> sqlx::Result<Option<Self>> {
        let CommitVideoPath { address, commit, video, .. } = path;
        let Some(commit) = CommitId::parse(&commit) else { return Ok(None) };
        let project = server.readable(&address, reader).await?;
        Ok(project.map(|project| {
            let href = commit_href(&project, commit.as_str(), &video);
            Self { project, commit: Some(commit), video, href }
        }))
    }
}

/// The path of the page of the published video of `project` with the link id `link_id`.
pub fn watch_href(project: &Project, link_id: &str) -> String {
    let path = WatchPath { org: project.org.to_string(), link_id: link_id.to_owned() };
    WATCH.href(&path, &VideoQuery { at: None })
}

impl Server {
    /// The link of the published video of `project` with the link id `link_id`.
    pub fn watch_link(&self, project: &Project, link_id: &str) -> String {
        format!("{}{}", self.settings.app_url.url, watch_href(project, link_id))
    }

    /// The link of the video `video` of the build of a commit.
    pub fn commit_link(&self, project: &Project, commit: &str, video: &str) -> String {
        format!("{}{}", self.settings.app_url.url, commit_href(project, commit, video))
    }
}

/// The path of the page of the video `video` of the build of a commit.
fn commit_href(project: &Project, commit: &str, video: &str) -> String {
    let (ProjectPath { org, address }, commit) = (path_of(project), commit.to_owned());
    let path = CommitVideoPath { org, address, commit, video: video.to_owned() };
    COMMIT_VIDEO.href(&path, &VideoQuery { at: None })
}

pub fn no_video() -> Reply {
    missing("no video at this link")
}

/// The page of a stranger: the one video that the link id opens. Only for a listed project, it has the link of the playlist
/// and the next video.
async fn page_of_stranger(
    server: &Server,
    stranger: &Stranger,
    WatchPath { link_id, .. }: WatchPath,
    opened: Opened,
) -> Result<WatchProps, Failure> {
    let Opened { project, hash, site, video } = opened;
    // The site is in the URL, so the player loads each file from one version.
    let file = LinkFilePath {
        org: stranger.org.address.to_string(),
        link_id,
        site: hash,
        path: format!("{}/", video.id),
    };
    let frame = format!("{}{}", server.settings.app_url.url, WATCH_FILE.href(&file));
    let (mut playlist, mut next) = (None, None);
    if project.visibility == Visibility::PublicListed
        && let Some((shown, of)) = playlist_of(&site, &project, None, &video.id)
    {
        let after = of.videos.get(shown.position).and_then(|id| site.video(id));
        if let Some(after) = after {
            let link = watch_href(&project, &after.link_id);
            next = Some(NextVideo { title: after.title.clone(), link });
        }
        playlist = Some(shown);
    }
    Ok(WatchProps {
        bar: bar_of_stranger(server, stranger),
        head: PageHead { title: video.title, description: video.description },
        frame,
        playlist,
        next,
    })
}

/// The page of a person, with the page `shown` of its closed issues.
pub async fn video_page(
    view: &View,
    asked: &VideoAt,
    query: &VideoQuery,
    shown: Option<ClosedPage<'_>>,
) -> Result<VideoProps, Reply> {
    let server = &view.server;
    let VideoAt { project, commit, video, href } = asked;
    let ProjectPath { org, address } = path_of(project);
    let Passed { build, id, site } = shown_build(view, project, commit.as_ref()).await?;
    let known = site.video(video).ok_or_else(no_video)?;
    let said = server.said(known).await?;
    let (playlist, _) = playlist_of(&site, project, commit.as_ref(), video).ok_or_else(no_video)?;
    let bar = bar_of(view, project, &build, commit.as_ref(), |build, site| {
        site.video(video).map(|video| commit_href(project, &build.commit, &video.id))
    })
    .await?;
    // A place that the video does not have does not count.
    let start = query.at.as_ref().and_then(|at| start_of(&said.video, at)).unwrap_or_default();
    let page = SiteFilePath { org: org.clone(), site: id, path: format!("{video}/") };
    let row = match commit {
        Some(_) => server.store.draft(&project.id, &build.branch).await?,
        None => None,
    };
    let takes = takes(project, row.as_ref()).writing();
    let draft = row.as_ref().map(|draft| draft.branch.clone());
    let threads = match &draft {
        Some(branch) => server.threads(&project.id, branch).await?,
        None => Vec::new(),
    };
    let (issues, draft_issues) = match (&draft, commit) {
        (Some(branch), Some(commit)) => {
            let versions = server.store.versions(&project.id).await?;
            let base = base_of(server, project, &versions, commit).await?;
            let published = server.published(&project.id).await?.map(|published| published.site);
            let version = row.and_then(|draft| draft.version).map(|(_, commit)| commit);
            let before = &server.before(project, &base, published).await?;
            let of =
                DraftSaid { branch, commit, version: version.as_ref(), site: Some(&site), before };
            (Vec::new(), server.draft_issues(project, &of, Some(video)).await?)
        }
        _ => (server.issues_of_video(&project.id, &said).await?, Vec::new()),
    };
    let closed = server.closed_issues(project, &said, shown).await?;
    let closed = closed.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let shared = commit.is_none() && project.archived.is_none();
    Ok(VideoProps {
        head: page_head(&[&known.title, &project.name]),
        org,
        address,
        commit: build.commit.clone(),
        video: video.clone(),
        title: known.title.clone(),
        frame: format!("{}{}{start}", server.settings.app_url.url, SITE_FILE.href(&page)),
        playlist,
        share: shared.then(|| share_of(server, project, known)),
        paragraphs: paragraphs_of(&said),
        issues,
        draft_issues,
        closed,
        link: href.clone(),
        threads,
        takes,
        draft,
        bar,
    })
}

/// The link of the published video `video` for the dialog **Share**: the same for each visibility. The player for a page
/// of another site opens only when the project is public.
fn share_of(server: &Server, project: &Project, video: &SiteVideo) -> Share {
    let visibility = project.visibility;
    let embed = match visibility {
        Visibility::Private => None,
        Visibility::PublicUnlisted | Visibility::PublicListed => {
            Some(code(server, project, &video.link_id, &video.title))
        }
    };
    Share { link: server.watch_link(project, &video.link_id), embed, visibility }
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
