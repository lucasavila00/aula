//! The page of a video: the top bar, and the video in a frame.
//!
//! | Link | What it plays | Who opens it |
//! | --- | --- | --- |
//! | `/<org>/v/<link id>` | The published video | A person, and a stranger when the project is public (`strangers.rs`) |
//! | `/<org>/projects/<address>/revisions/<revision>/videos/<video>/<branch>` | The video of a revision of a draft | A person |
//! | `/<org>/projects/<address>/history/<version>/videos/<video>` | The video of a version | A person |
//!
//! The link names the one parent of the page: the project, the draft or the version. **Next** opens the next video of
//! the playlist in the same version or revision. The player shows the playlist and what comes after the video
//! (`VideoPlaylist`), also in the same version or revision.
//!
//! A person gets the page of the app, with the issues. A stranger gets a page with its own data type, which has only
//! what anyone can see.
//!
//! `?at=<chapter id>.<number>` is the paragraph where the video starts, and `?at=<chapter id>` is the start of the
//! chapter (ADR 57). The page of a person gives the place to the frame. No page of a stranger has such a link.

use aula_cloud_contract::{
    ClosedIssues, DRAFT_VIDEO_CHANGES, IssueView, LinkFilePath, PageHead, ProjectPath,
    REVISION_VIDEO, RevisionVideoPath, RevisionVideoQuery, SITE_FILE, Share, SiteFilePath,
    TopBarData, TopBarDraft, TopBarUp, VERSION_VIDEO, VERSION_VIDEO_CHANGES, VersionVideoPath,
    VideoProps, VideoQuery, WATCH, WATCH_FILE, WatchPath, WatchProps,
};
use aula_cloud_rules::Visibility;
use aula_cloud_rules::git::CommitId;
use aula_cloud_rules::sites::SiteFile;
use aula_cloud_store::projects::{Address, Project, ProjectId};
use aula_cloud_store::records::{self, DraftRow, ShownBuild, StoredRevision, StoredVersion};
use aula_contract::{ListedVideo, SiteVideo, SnapshotVideo, VideoPlaylist, chapter_number};
use aula_inertia::{Reply, Request, page_here};
use axum::http::HeaderMap;

use super::changes::base_of;
use super::drafts::{draft_href, level_of};
use super::history::version_level;
use super::view::{
    Passed, View, bar_of_no_member, missing, open_still_url, page_head, path_of, project_href,
    still_url,
};
use super::{Stranger, Visitor, WebApp};
use crate::answer::Failure;
use crate::embed::code;
use crate::issues::{ClosedPage, DraftSaid, paragraphs_of, takes};
use crate::paging::at_url;
use crate::roles::Reader;
use crate::search::words_of;
use crate::server::Server;
use crate::snapshot_diff::paragraph_at;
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
            let asked = VideoAt::published(&view.server, &path, &view.member.reader()).await?;
            video_page(&view, &request, &asked.map_err(no_video)?, &query).await
        }
    }
}

/// The video of a revision of a draft.
pub async fn of_revision(
    _: WebApp,
    view: View,
    request: Request,
    path: RevisionVideoPath,
    query: RevisionVideoQuery,
) -> Result<VideoProps, Reply> {
    let asked = VideoAt::of_revision(&view.server, &path, &view.member.reader()).await?;
    let query = VideoQuery { at: query.at, ..VideoQuery::default() };
    video_page(&view, &request, &asked.map_err(no_video)?, &query).await
}

/// The video of a version.
pub async fn of_version(
    _: WebApp,
    view: View,
    request: Request,
    path: VersionVideoPath,
    query: VideoQuery,
) -> Result<VideoProps, Reply> {
    let asked = VideoAt::of_version(&view.server, &path, &view.member.reader()).await?;
    video_page(&view, &request, &asked.map_err(no_video)?, &query).await
}

/// The video of a video link, in a project that the person can read.
pub struct VideoAt {
    pub project: Project,
    pub of: VideoOf,
    /// The `localId` of the video in the build of `of`.
    pub local_id: String,
    /// The path of its page, at the main address of the project.
    pub href: String,
}

/// The part of a project that has a video: the parent of its page.
pub enum VideoOf {
    /// The published version, with its commit.
    Published(CommitId),
    Revision {
        draft: Box<DraftRow>,
        revision: StoredRevision,
    },
    Version(StoredVersion),
}

impl VideoOf {
    pub const fn commit(&self) -> &CommitId {
        match self {
            Self::Published(commit) => commit,
            Self::Revision { revision, .. } => &revision.commit,
            Self::Version(version) => &version.commit,
        }
    }

    pub fn draft(&self) -> Option<&DraftRow> {
        match self {
            Self::Revision { draft, .. } => Some(draft),
            Self::Published(_) | Self::Version(_) => None,
        }
    }
}

/// Why a link names no video. `None`: its link id or its project does not exist for the reader.
pub type NoVideo = Option<String>;

/// The path of a video link.
pub enum VideoLink {
    Published(WatchPath),
    Revision(RevisionVideoPath),
    Version(VersionVideoPath),
}

impl VideoLink {
    /// `None`: `path` is not that of a video link.
    pub fn read(path: &str) -> Option<Self> {
        let published = WATCH.read(path).map(Self::Published);
        published
            .or_else(|| REVISION_VIDEO.read(path).map(Self::Revision))
            .or_else(|| VERSION_VIDEO.read(path).map(Self::Version))
    }

    /// The address of the organization.
    pub fn org(&self) -> &str {
        match self {
            Self::Published(path) => &path.org,
            Self::Revision(path) => &path.org,
            Self::Version(path) => &path.org,
        }
    }
}

impl VideoAt {
    /// The video of a link of the organization of `reader`.
    pub async fn read(
        server: &Server,
        link: &VideoLink,
        reader: &Reader,
    ) -> Result<Result<Self, NoVideo>, Failure> {
        match link {
            VideoLink::Published(path) => Self::published(server, path, reader).await,
            VideoLink::Revision(path) => Self::of_revision(server, path, reader).await,
            VideoLink::Version(path) => Self::of_version(server, path, reader).await,
        }
    }

    /// The published video of a link id.
    pub async fn published(
        server: &Server,
        path: &WatchPath,
        reader: &Reader,
    ) -> Result<Result<Self, NoVideo>, Failure> {
        let row = sqlx::query!(
            r#"SELECT l.project AS "project: ProjectId", a.address AS "address: Address"
               FROM link_ids l
               JOIN project_addresses a ON a.project = l.project AND a.main
               WHERE l.org = $1 AND l.link_id = $2"#,
            reader.org().key(),
            path.link_id,
        );
        let Some(row) = row.fetch_optional(&server.store.database).await? else {
            return Ok(Err(None));
        };
        let published = server.video_of_link(&row.project, &path.link_id).await?;
        let Some((Passed { build, .. }, video)) = published else { return Ok(Err(None)) };
        let project = server.readable(row.address.as_str(), reader).await?;
        let Some(project) = project else { return Ok(Err(None)) };
        let href = watch_href(&project, &path.link_id);
        let commit = CommitId::parse(&build.commit).ok_or("a build has no commit")?;
        Ok(Ok(Self { project, of: VideoOf::Published(commit), local_id: video.id, href }))
    }

    /// The video of a revision of a draft.
    pub async fn of_revision(
        server: &Server,
        path: &RevisionVideoPath,
        reader: &Reader,
    ) -> Result<Result<Self, NoVideo>, Failure> {
        let RevisionVideoPath { address, revision: number, local_id, branch, .. } = path;
        let Some(project) = server.readable(address, reader).await? else { return Ok(Err(None)) };
        let Some(draft) = records::draft(&server.store.database, &project.id, branch).await? else {
            return Ok(Err(Some("no draft at this link".to_owned())));
        };
        let revisions = server.store.revisions(&project.id, branch).await?;
        let mut revisions = revisions.into_iter().map(|(revision, _)| revision);
        let Some(revision) = revisions.find(|revision| revision.number == *number) else {
            return Ok(Err(Some(format!("No revision {number} in this draft."))));
        };
        let href = revision_href(&project, branch, *number, local_id);
        let of = VideoOf::Revision { draft: Box::new(draft), revision };
        Ok(Ok(Self { project, of, local_id: local_id.clone(), href }))
    }

    /// The video of a version.
    pub async fn of_version(
        server: &Server,
        path: &VersionVideoPath,
        reader: &Reader,
    ) -> Result<Result<Self, NoVideo>, Failure> {
        let VersionVideoPath { address, version: number, local_id, .. } = path;
        let Some(project) = server.readable(address, reader).await? else { return Ok(Err(None)) };
        let versions = server.store.versions(&project.id).await?;
        let Some(version) = versions.into_iter().find(|version| version.number == *number) else {
            return Ok(Err(Some(format!("{address} has no version {number}"))));
        };
        let href = version_href(&project, *number, local_id);
        Ok(Ok(Self { project, of: VideoOf::Version(version), local_id: local_id.clone(), href }))
    }
}

/// The path of the page of the published video of `project` with the link id `link_id`.
pub fn watch_href(project: &Project, link_id: &str) -> String {
    let path = WatchPath { org: project.org.to_string(), link_id: link_id.to_owned() };
    WATCH.href(&path, &VideoQuery::default())
}

impl Server {
    /// The link of the published video of `project` with the link id `link_id`.
    pub fn watch_link(&self, project: &Project, link_id: &str) -> String {
        format!("{}{}", self.config.app_url.url, watch_href(project, link_id))
    }

    /// The link of the video `video` of the revision `revision` of the draft `branch`.
    pub fn revision_link(
        &self,
        project: &Project,
        branch: &str,
        revision: i64,
        video: &str,
    ) -> String {
        let href = revision_href(project, branch, revision, video);
        format!("{}{href}", self.config.app_url.url)
    }

    /// The link of the video `video` of the version `version`.
    pub fn version_link(&self, project: &Project, version: i64, video: &str) -> String {
        format!("{}{}", self.config.app_url.url, version_href(project, version, video))
    }
}

/// The path of the page of the video `video` of the revision `revision` of the draft `branch`.
fn revision_href(project: &Project, branch: &str, revision: i64, video: &str) -> String {
    let (ProjectPath { org, address }, branch) = (path_of(project), branch.to_owned());
    let path = RevisionVideoPath { org, address, revision, local_id: video.to_owned(), branch };
    REVISION_VIDEO.href(&path, &RevisionVideoQuery::default())
}

/// The path of the page of the video `video` of the version `version`.
fn version_href(project: &Project, version: i64, video: &str) -> String {
    let ProjectPath { org, address } = path_of(project);
    let path = VersionVideoPath { org, address, version, local_id: video.to_owned() };
    VERSION_VIDEO.href(&path, &VideoQuery::default())
}

/// The answer of a page whose link names no video.
fn no_video(why: NoVideo) -> Reply {
    missing(why.unwrap_or_else(|| "no video at this link".to_owned()))
}

/// The page of a stranger: the one video that the link id opens. Only for a listed project, it has the way up to the
/// project and the playlist.
async fn page_of_stranger(
    server: &Server,
    stranger: &Stranger,
    WatchPath { link_id, .. }: WatchPath,
    opened: Opened,
) -> Result<WatchProps, Failure> {
    let Opened { project, hash, site, video } = opened;
    // The site is in the URL, so the player loads each file from one version.
    let player = |link_id: &str, id: &str| {
        WATCH_FILE.href(&LinkFilePath {
            org: stranger.org.address.to_string(),
            link_id: link_id.to_owned(),
            site: hash.clone(),
            path: format!("{id}/"),
        })
    };
    let frame = format!("{}{}", server.config.app_url.url, player(&link_id, &video.id));
    let (mut up, mut playlist) = (None, None);
    if project.visibility == Visibility::PublicListed {
        let (name, href) = (Some(project.name.clone()), project_href(&project));
        up = Some(TopBarUp { project: name, href, level: None });
        playlist = playlist_of(server, &site, &video.id, |one| Urls {
            link: watch_href(&project, &one.link_id),
            frame: player(&one.link_id, &one.id),
            still: open_still_url(&project, &hash, one),
        });
    }
    Ok(WatchProps {
        bar: TopBarData { up, ..bar_of_no_member(server, stranger.person.as_ref()) },
        head: PageHead { title: video.title, description: video.description },
        frame,
        playlist,
    })
}

/// The page of a person. The server searches only the closed issues, and gives them only when the query asks for them: the
/// browser has all the open ones.
async fn video_page(
    view: &View,
    request: &Request,
    asked: &VideoAt,
    query: &VideoQuery,
) -> Result<VideoProps, Reply> {
    let server = &view.server;
    let VideoAt { project, of, local_id, .. } = asked;
    let ProjectPath { org, address } = path_of(project);
    let Passed { build, id: hash, site } = shown_build(view, project, of.commit()).await?;
    let known = site.video(local_id).ok_or_else(|| no_video(None))?;
    let said = server.said(known).await?;
    let bar = bar_of(view, project, of, known).await?;
    let player = |id: &str| {
        let path = SiteFilePath { org: org.clone(), site: hash.clone(), path: format!("{id}/") };
        SITE_FILE.href(&path)
    };
    let link = |one: &SiteVideo| match of {
        VideoOf::Published(_) => watch_href(project, &one.link_id),
        VideoOf::Revision { draft, revision } => {
            revision_href(project, &draft.branch, revision.number, &one.id)
        }
        VideoOf::Version(version) => version_href(project, version.number, &one.id),
    };
    let playlist = playlist_of(server, &site, local_id, |one| Urls {
        link: link(one),
        frame: player(&one.id),
        still: still_url(project, &hash, one),
    });
    let frame = format!("{}{}", server.config.app_url.url, player(local_id));
    // A place that the video does not have does not count.
    let start = query.at.as_ref().and_then(|at| start_of(&said.video, at)).unwrap_or_default();
    let takes = takes(project, of.draft());
    let draft = of.draft().map(|draft| draft.branch.clone());
    let all = match of {
        VideoOf::Revision { draft, revision } => {
            let shown = Some((revision.number, &site));
            server.comments(project, &draft.branch, shown, None).await?
        }
        VideoOf::Published(_) | VideoOf::Version(_) => Vec::new(),
    };
    let (comments, others): (Vec<_>, Vec<_>) = all.into_iter().partition(|comment| {
        comment.place.as_ref().is_some_and(|place| place.link_id == known.link_id)
    });
    let other_open_comments = others.iter().filter(|comment| comment.open).count();
    let (issues, draft_issues, closed) = match of {
        VideoOf::Revision { draft, revision } => {
            let versions = server.store.versions(&project.id).await?;
            let base = base_of(server, project, &versions, &draft.branch, &revision.commit).await?;
            let published = server.published(&project.id).await?.map(|published| published.site);
            let before = &server.before(project, &base, published).await?;
            let of = DraftSaid {
                branch: &draft.branch,
                revision: revision.number,
                version: draft.version.as_ref().map(|(_, commit)| commit),
                site: Some(&site),
                before,
            };
            let issues = server.draft_issues(project, &of, Some(&known.link_id)).await?;
            (Vec::new(), issues, ClosedIssues { count: 0, page: None })
        }
        VideoOf::Published(_) | VideoOf::Version(_) => {
            let words = words_of(query.q.as_deref());
            let shown = (query.view == Some(IssueView::Closed))
                .then_some(ClosedPage { cursor: query.cursor.as_deref() });
            let closed = server.closed_issues(project, &said, &words, shown).await?;
            let closed =
                at_url(request, closed, |closed| closed.page.as_ref()?.previous_cursor.as_ref())?;
            (server.issues_of_video(&project.id, &said).await?, Vec::new(), closed)
        }
    };
    let shared = matches!(of, VideoOf::Published(_)) && project.archived.is_none();
    Ok(VideoProps {
        head: page_head(&[&known.title, &project.name]),
        org,
        address,
        commit: build.commit.clone(),
        local_id: local_id.clone(),
        link_id: known.link_id.clone(),
        title: known.title.clone(),
        frame: format!("{frame}{start}"),
        playlist,
        share: shared.then(|| share_of(server, project, known)),
        paragraphs: paragraphs_of(&said),
        issues,
        draft_issues,
        closed,
        comments,
        other_open_comments,
        takes,
        draft,
        bar,
    })
}

/// The build whose videos a page shows: the newest one of `commit` that passed.
async fn shown_build(view: &View, project: &Project, commit: &CommitId) -> Result<Passed, Reply> {
    let builds = view.server.store.builds_of(&project.id, commit.as_str()).await?;
    let build = match ShownBuild::of(&builds) {
        ShownBuild::Passed(build) => build,
        ShownBuild::Active(_) => {
            return Err(missing(
                "the video is being prepared: open this link again in a few minutes",
            ));
        }
        ShownBuild::Ended(_) => {
            return Err(missing(
                "the video could not be prepared: the page of its draft says what to do",
            ));
        }
        ShownBuild::None if view.server.will_build(project, commit).await? => {
            return Err(missing(
                "the video waits for its turn: open this link again in a few minutes",
            ));
        }
        ShownBuild::None => {
            return Err(missing("the video is not ready: ask your agent to look at its draft"));
        }
    };
    let passed = view.server.passed(Some(build)).await?;
    Ok(passed.ok_or_else(|| Failure::from("a build that passed has no site"))?)
}

/// The top bar of the page of the video `video`.
async fn bar_of(
    view: &View,
    project: &Project,
    of: &VideoOf,
    video: &SiteVideo,
) -> Result<TopBarData, Failure> {
    let (draft, revision) = match of {
        VideoOf::Published(_) => return Ok(view.bar_in_project(project, project_href(project))),
        VideoOf::Version(version) => {
            return Ok(view.bar_in_level(project, version_level(project, version)));
        }
        VideoOf::Revision { draft, revision } => (draft, revision),
    };
    let branch = &draft.branch;
    let same = |revision: &StoredRevision, site: &SiteFile| {
        let video = site.linked(&video.link_id)?;
        Some(revision_href(project, branch, revision.number, &video.id))
    };
    let shown = view.server.shown_revision(project, branch, revision.number, same).await?;
    let (state, href) = (draft.state(), draft_href(project, branch));
    let bar = view.bar_in_level(project, level_of(project, branch, &draft.name));
    Ok(TopBarData { draft: Some(TopBarDraft { state, href, revision: shown }), ..bar })
}

/// The top bar of an error of a page below a draft or a version. `path` is that of the page, and names its parent. `None`:
/// it is another page, or the person can open no such parent.
pub async fn bar_of_error(view: &View, path: &str) -> Result<Option<TopBarData>, Failure> {
    let video = REVISION_VIDEO.read(path).map(|path| (path.address, path.branch));
    let of_draft =
        video.or_else(|| DRAFT_VIDEO_CHANGES.read(path).map(|path| (path.address, path.branch)));
    let video = VERSION_VIDEO.read(path).map(|path| (path.address, path.version));
    let of_version =
        video.or_else(|| VERSION_VIDEO_CHANGES.read(path).map(|path| (path.address, path.version)));
    let address = of_draft.as_ref().map(|(address, _)| address);
    let Some(address) = address.or(of_version.as_ref().map(|(address, _)| address)) else {
        return Ok(None);
    };
    let Some(project) = view.server.readable(address, &view.member.reader()).await? else {
        return Ok(None);
    };
    let level = if let Some((_, branch)) = &of_draft {
        let draft = records::draft(&view.server.store.database, &project.id, branch).await?;
        draft.map(|draft| level_of(&project, branch, &draft.name))
    } else {
        let versions = view.server.store.versions(&project.id).await?;
        let version = versions.iter().find(|version| {
            of_version.as_ref().is_some_and(|(_, number)| *number == version.number)
        });
        version.map(|version| version_level(&project, version))
    };
    Ok(level.map(|level| view.bar_in_level(&project, level)))
}

/// The paths of a video of a playlist.
struct Urls {
    /// That of its page.
    link: String,
    /// That of the page of its player.
    frame: String,
    /// That of its picture.
    still: String,
}

/// The playlist of the video `video` of `site`, with the paths `urls` of each video.
fn playlist_of(
    server: &Server,
    site: &SiteFile,
    video: &str,
    urls: impl Fn(&SiteVideo) -> Urls,
) -> Option<VideoPlaylist<ListedVideo>> {
    let app = &server.config.app_url.url;
    let listed = |one: &SiteVideo| {
        let Urls { link, frame, still } = urls(one);
        ListedVideo {
            local_id: one.id.clone(),
            title: one.title.clone(),
            link,
            frame: format!("{app}{frame}"),
            still: format!("{app}{still}"),
        }
    };
    let playlists: Vec<_> = site
        .playlists()
        .map(|(playlist, videos)| {
            (playlist.title.as_str(), videos.into_iter().map(listed).collect())
        })
        .collect();
    VideoPlaylist::of(&playlists, |one| one.local_id == video)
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
    let chapter = chapter_number(video.chapters.iter().map(|chapter| &*chapter.id), id)?;
    let Some(number) = number else { return Some(format!("?chapterNumber={chapter}")) };
    let number = number.parse().ok()?;
    paragraph_at(video, id, number).map(|_| format!("?chapterNumber={chapter}&paragraph={number}"))
}
