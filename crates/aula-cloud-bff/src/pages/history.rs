//! The versions of a project: the list, the page of a version, and the diff of a video of it.

use aula_cloud_contract::{
    DiffFrom, DiffFromKind, HistoryProps, ProjectPath, TopBarLevel, VersionPath, VersionProps,
    VersionVideoPath, VideoDiffProps,
};
use aula_cloud_s2s_contract::VersionCommits;
use aula_cloud_store::projects::{Address, Project};
use aula_cloud_store::records::{VersionRow, current, newest};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::changes::base_of_version;
use super::drafts::NO_CHANGES;
use super::runs::rows_of;
use super::view::{View, info, missing, page_head, path_of, tab_videos, version_of};

/// The link of the tab History of a project.
pub fn history_href(project: &Project) -> String {
    aula_cloud_contract::HISTORY.href(&path_of(project), &())
}

fn version_href(project: &Project, version: &VersionRow) -> String {
    let path = VersionPath {
        org: project.org.to_string(),
        address: project.address.to_string(),
        version: version.number,
    };
    aula_cloud_contract::VERSION.href(&path, &())
}

/// The level above the pages of a video of a version: the version.
pub fn version_level(project: &Project, version: &VersionRow) -> TopBarLevel {
    TopBarLevel {
        title: format!("Version {}", version.number),
        href: version_href(project, version),
    }
}

fn video_href(project: &Project, version: &VersionRow, video: &str) -> String {
    let (ProjectPath { org, address }, video) = (path_of(project), video.to_owned());
    let path = VersionVideoPath { org, address, version: version.number, video };
    aula_cloud_contract::VERSION_VIDEO_CHANGES.href(&path, &())
}

/// The version `number` of `versions`, or the answer when there is none.
fn find<'a>(
    versions: &'a [VersionRow],
    address: &Address,
    number: i64,
) -> Result<&'a VersionRow, Reply> {
    let version = versions.iter().find(|version| version.number == number);
    version.ok_or_else(|| missing(format!("{address} has no version {number}")))
}

/// Each version, newest first, with what it changed in one line.
pub async fn history(
    app: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    (): (),
) -> Result<HistoryProps, Reply> {
    let project = view.project(&path.address).await?;
    let versions = app.server.store.versions(&project.id).await?;
    let drafts = app.server.drafts(&project.id).await?;
    let mut rows = Vec::new();
    for version in &versions {
        let draft = drafts.iter().find(|draft| draft.branch == version.draft);
        let draft_name = draft.map_or(&version.draft, |draft| &draft.name).clone();
        rows.push(aula_cloud_contract::VersionRow {
            version: version_of(version),
            draft_name,
            summary: version.summary.clone(),
        });
    }
    Ok(HistoryProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["History", &project.name]),
        project: view.head_of(&project).await?,
        versions: rows,
    })
}

pub async fn version(
    app: WebApp,
    view: View,
    request: Request,
    path: VersionPath,
    (): (),
) -> Result<VersionProps, Reply> {
    let project = view.project(&path.address).await?;
    let versions = app.server.store.versions(&project.id).await?;
    let version = find(&versions, &project.address, path.version)?;
    let commit = version.commit.as_str();
    let builds = app.server.store.builds_of(&project.id, commit).await?;
    let passed = app.server.passed(current(&builds)).await?;
    let link = |video: &str| app.server.version_link(&project, version.number, video);
    let not_complete = match &passed {
        Some(passed) => app.server.not_complete(&passed.site, None).await?,
        None => Vec::new(),
    };
    let videos = passed.as_ref().map(|passed| tab_videos(&project, passed, &not_complete, link));
    let href = |video: &str| Some(video_href(&project, version, video));
    let base = base_of_version(&versions, version);
    let site = app.server.site_of(&project.id, version.source.as_str()).await?;
    let changes =
        app.server.changes(&project, &base, site.as_ref(), |video| Some(link(video)), href).await?;
    let changes = changes.map(|changes| view.shown_changes(changes));
    let code_changes = view.code_changes_from(&request, &project, &base, &version.source).await?;
    let repository = project.id.repository().clone();
    let call = VersionCommits { repository, commit: version.commit.clone() };
    let squashed = view.squashed(&project, &versions, call).await?;
    let build = newest(&builds).filter(|_| view.member.person.code_mode);
    let tasks: Vec<_> = build.map(|build| build.task).into_iter().collect();
    let runs = app.server.runs_of(&tasks).await?;
    Ok(VersionProps {
        bar: view.bar_in_project(&project, history_href(&project)),
        head: page_head(&[&format!("Version {}", version.number), &project.name]),
        check: view.check(&builds),
        retry: view.retry_of(&project, &builds).await?,
        commits: squashed.commits,
        commit_count: squashed.count,
        runs: rows_of(&project, &runs),
        version: version_of(version),
        draft_name: app.server.store.branch_name(&project.id, &version.draft).await?,
        current: videos,
        changes,
        base,
        code_changes,
        info: passed.map(|passed| info(&passed.site)),
        org: project.org.to_string(),
        address: project.address.to_string(),
    })
}

/// The diff of one video of a version.
pub async fn video(
    app: WebApp,
    view: View,
    _: Request,
    path: VersionVideoPath,
    (): (),
) -> Result<VideoDiffProps, Reply> {
    let project = view.project(&path.address).await?;
    let versions = app.server.store.versions(&project.id).await?;
    let version = find(&versions, &project.address, path.version)?;
    let link = |video: &str| Some(app.server.version_link(&project, version.number, video));
    let href = |video: &str| Some(video_href(&project, version, video));
    let base = base_of_version(&versions, version);
    let site = app.server.site_of(&project.id, version.source.as_str()).await?;
    let changes = app.server.changes(&project, &base, site.as_ref(), link, href).await?;
    let changes = changes.ok_or_else(|| missing(NO_CHANGES))?;
    let changes = view.shown_changes(changes);
    let video = changes.videos.iter().find(|video| video.id == path.video).cloned();
    let video =
        video.ok_or_else(|| missing(format!("this version has no video {}", path.video)))?;
    Ok(VideoDiffProps {
        bar: view.bar_in_level(&project, version_level(&project, version)),
        head: page_head(&[&format!("Changes of {}", video.title), &project.name]),
        video,
        changes,
        from: DiffFrom {
            kind: DiffFromKind::Version,
            name: format!("version {}", version.number),
            href: version_href(&project, version),
        },
        base,
    })
}
