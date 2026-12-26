//! The versions of a project: the list, the page of a version, and the diff of a video of it.

use aula_cloud_contract::{
    DiffFrom, DiffFromKind, HistoryProps, ProjectPath, VersionPath, VersionProps, VersionVideoPath,
    VideoDiffProps,
};
use aula_cloud_s2s_contract::VersionCommits;
use aula_cloud_store::projects::Address;
use aula_cloud_store::records::{VersionRow, current};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::builds::listed;
use super::changes::base_of_version;
use super::drafts::retryable;
use super::view::{View, head, info, missing, path_of, project_href, version_of};

/// A number of a version, as a link has it.
#[expect(clippy::cast_precision_loss, reason = "a project has fewer than 2^53 versions")]
const fn number_of(version: &VersionRow) -> f64 {
    version.number as f64
}

/// The link of the tab History of a project.
pub fn history_href(address: &Address) -> String {
    aula_cloud_contract::HISTORY.href(&path_of(address), &())
}

fn version_href(address: &Address, version: &VersionRow) -> String {
    let path = VersionPath { address: address.to_string(), version: number_of(version) };
    aula_cloud_contract::VERSION.href(&path, &())
}

fn video_href(address: &Address, version: &VersionRow, video: &str) -> String {
    let (address, video) = (address.to_string(), video.to_owned());
    let path = VersionVideoPath { address, version: number_of(version), video };
    aula_cloud_contract::VERSION_VIDEO.href(&path, &())
}

/// The version `number` of `versions`, or the answer when there is none.
#[expect(clippy::float_cmp, reason = "the numbers are whole")]
fn find<'a>(
    versions: &'a [VersionRow],
    address: &Address,
    number: f64,
) -> Result<&'a VersionRow, Reply> {
    let version = versions.iter().find(|version| number_of(version) == number);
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
        let commit = version.commit.as_str();
        let summary = if version.number == 1 {
            Some("The first version.".to_owned())
        } else {
            let base = base_of_version(&versions, version);
            let said = app.server.said(&project.id, version.source.as_str()).await?;
            let changes = app.server.changes(&project, &base, said.as_ref(), commit, |_| None);
            changes.await?.map(|changes| changes.line)
        };
        let draft = drafts.iter().find(|draft| draft.branch == version.draft);
        let draft_name = draft.map_or(&version.draft, |draft| &draft.name).clone();
        rows.push(aula_cloud_contract::VersionRow {
            version: version_of(version),
            draft_name,
            summary,
        });
    }
    Ok(HistoryProps {
        bar: view.bar_of_project(&project),
        head: head(&["History", &project.name]),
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
    let said = app.server.said_of(current(&builds)).await?;
    let videos = passed.as_ref().zip(said.as_ref());
    let videos = videos.map(|(passed, said)| app.server.tab_videos(&project.address, passed, said));
    let href = |video: &str| Some(video_href(&project.address, version, video));
    let base = base_of_version(&versions, version);
    let said = app.server.said(&project.id, version.source.as_str()).await?;
    let changes = app.server.changes(&project, &base, said.as_ref(), commit, href).await?;
    let code_changes = view.code_changes_from(&request, &project, &base, &version.source).await?;
    let repository = project.id.repository().clone();
    let squashed =
        app.server.git.call(VersionCommits { repository, commit: version.commit.clone() }).await?;
    let (commits, _) = view.squashed_commits(&project, &versions, &squashed).await?;
    let is_newest = versions.first().is_some_and(|newest| newest.number == version.number);
    let listed = builds.iter().map(|build| listed(&project, build));
    Ok(VersionProps {
        bar: view.bar_in_project(&project, history_href(&project.address)),
        head: head(&[&format!("Version {}", version.number), &project.name]),
        check: app.server.check(&builds).await?,
        commits,
        commit_count: squashed.len(),
        builds: listed.collect(),
        retryable: retryable(&project, &builds, is_newest),
        version: version_of(version),
        draft_name: app.server.store.branch_name(&project.id, &version.draft).await?,
        current: videos.transpose()?,
        changes,
        base,
        code_changes,
        info: passed.map(|passed| info(&passed.site)),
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
    let commit = version.commit.as_str();
    let href = |video: &str| Some(video_href(&project.address, version, video));
    let base = base_of_version(&versions, version);
    let said = app.server.said(&project.id, version.source.as_str()).await?;
    let changes = app.server.changes(&project, &base, said.as_ref(), commit, href).await?;
    let changes = changes.ok_or_else(|| missing("the changes show when the build passes"))?;
    let video = changes.videos.iter().find(|video| video.id == path.video).cloned();
    let video =
        video.ok_or_else(|| missing(format!("this version has no video {}", path.video)))?;
    Ok(VideoDiffProps {
        bar: view.bar_in_project(&project, project_href(&project.address)),
        head: head(&[&format!("Changes of {}", video.title), &project.name]),
        video,
        changes,
        from: DiffFrom {
            kind: DiffFromKind::Version,
            name: format!("version {}", version.number),
            href: version_href(&project.address, version),
        },
        base,
    })
}
