//! The versions of a project: the list, the page of a version, and the diff of a video of it.

use aula_cloud_contract::{
    DiffFrom, DiffFromKind, HistoryProps, RepositoryPath, VersionPath, VersionProps, VersionRow,
    VersionVideoPath, VideoDiffProps,
};
use aula_git_server::Version;
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::changes::{base_of, changes_line};
use super::view::{View, missing, project_href, version_of};
use crate::records::{current, name_of};

/// A number of a version, as a link has it.
#[expect(clippy::cast_precision_loss, reason = "a project has fewer than 2^53 versions")]
const fn number_of(version: &Version) -> f64 {
    version.number as f64
}

fn history_href(repository: &str) -> String {
    aula_cloud_contract::HISTORY.href(&RepositoryPath { repository: repository.to_owned() }, &())
}

fn version_href(repository: &str, version: &Version) -> String {
    let path = VersionPath { repository: repository.to_owned(), version: number_of(version) };
    aula_cloud_contract::VERSION.href(&path, &())
}

fn video_href(repository: &str, version: &Version, video: &str) -> String {
    let (repository, video) = (repository.to_owned(), video.to_owned());
    let path = VersionVideoPath { repository, version: number_of(version), video };
    aula_cloud_contract::VERSION_VIDEO.href(&path, &())
}

/// The version `number` of `versions`, or the answer when there is none.
#[expect(clippy::float_cmp, reason = "the numbers are whole")]
fn find<'a>(versions: &'a [Version], repository: &str, number: f64) -> Result<&'a Version, Reply> {
    let version = versions.iter().find(|version| number_of(version) == number);
    version.ok_or_else(|| missing(format!("{repository} has no version {number}")))
}

/// Each version, newest first, with what it changed in one line.
pub async fn history(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    (): (),
) -> Result<HistoryProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let versions = project.versions()?;
    let names = app.server.draft_names(&project.id).await?;
    let mut rows = Vec::new();
    for version in &versions {
        let commit = version.commit.as_str();
        let summary = if version.number == 1 {
            Some("The first version.".to_owned())
        } else {
            let base = base_of(&project, &versions, &version.commit)?;
            let changes = app.server.changes(&project, &base, commit, Some(version), |_| None);
            changes.await?.as_ref().map(changes_line)
        };
        let draft_name = name_of(&names, &version.draft);
        rows.push(VersionRow { version: version_of(version), draft_name, summary });
    }
    Ok(HistoryProps {
        bar: view.bar_of_project(),
        project: view.head_of(&project).await?,
        versions: rows,
    })
}

pub async fn version(
    app: WebApp,
    request: Request,
    path: VersionPath,
    (): (),
) -> Result<VersionProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let versions = project.versions()?;
    let version = find(&versions, &project.id, path.version)?;
    let commit = version.commit.as_str();
    let builds = app.server.builds_of(&project.id, commit).await?;
    let build = current(&builds);
    let videos = match build {
        Some(build) => app.server.tab_videos(build)?,
        None => None,
    };
    let href = |video: &str| Some(video_href(&project.id, version, video));
    let base = base_of(&project, &versions, &version.commit)?;
    let changes = app.server.changes(&project, &base, commit, Some(version), href).await?;
    Ok(VersionProps {
        bar: view.bar_in_project(&project.id, history_href(&project.id)),
        version: version_of(version),
        draft_name: app.server.branch_name(&project.id, &version.draft).await?,
        current: videos,
        changes,
        base,
        info: app.server.info(build)?,
        repository: project.id,
    })
}

/// The diff of one video of a version.
pub async fn video(
    app: WebApp,
    request: Request,
    path: VersionVideoPath,
    (): (),
) -> Result<VideoDiffProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let versions = project.versions()?;
    let version = find(&versions, &project.id, path.version)?;
    let commit = version.commit.as_str();
    let href = |video: &str| Some(video_href(&project.id, version, video));
    let base = base_of(&project, &versions, &version.commit)?;
    let changes = app.server.changes(&project, &base, commit, Some(version), href).await?;
    let changes = changes.ok_or_else(|| missing("the changes show when the build passes"))?;
    let video = changes.videos.iter().find(|video| video.id == path.video).cloned();
    let video =
        video.ok_or_else(|| missing(format!("this version has no video {}", path.video)))?;
    Ok(VideoDiffProps {
        bar: view.bar_in_project(&project.id, project_href(&project.id)),
        video,
        changes,
        from: DiffFrom {
            kind: DiffFromKind::Version,
            name: format!("version {}", version.number),
            href: version_href(&project.id, version),
        },
        base,
        repository: project.id,
    })
}
