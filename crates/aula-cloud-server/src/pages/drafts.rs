//! The drafts of a project and their commits: the list, the page of a draft, the diff of a video of
//! it, the history of a branch, and the page of a commit.

use std::collections::HashMap;

use aula_cloud_contract::{
    BranchPath, BranchProps, BranchRow, BranchVideo, BranchVideoPath, BranchesProps, CommitDetail,
    CommitPath, CommitProps, CommitRow, CommitsProps, DiffFrom, DiffFromKind, RepositoryPath,
    VideoDiffProps,
};
use aula_git_server::{CommitId, DraftState, Version};
use aula_inertia::{Reply, Request, redirect};

use super::WebApp;
use super::view::{
    Project, View, behind, drafts_href, iso_time, links_of, missing, project_href, reading,
    relative_time, squashed_of,
};
use crate::records::{Build, current, name_of, newest};

/// The commits of the page of a history, and those that **Show more** adds.
const COMMITS: usize = 30;

pub fn draft_href(repository: &str, branch: &str) -> String {
    let path = BranchPath { repository: repository.to_owned(), branch: branch.to_owned() };
    aula_cloud_contract::DRAFT.href(&path, &())
}

fn video_href(repository: &str, branch: &str, video: &str) -> String {
    let (repository, branch) = (repository.to_owned(), branch.to_owned());
    let path = BranchVideoPath { repository, video: video.to_owned(), branch };
    aula_cloud_contract::DRAFT_VIDEO.href(&path, &())
}

/// What the changes are from: "version 3", or `None` for a draft with no published base.
fn changes_from(versions: &[Version], base: Option<&str>) -> Option<String> {
    let base = versions.iter().find(|version| Some(version.commit.as_str()) == base);
    base.map(|version| format!("version {}", version.number))
}

/// The state of a draft.
pub fn state_of(
    project: &Project,
    versions: &[Version],
    branch: &str,
    head: &CommitId,
) -> aula_cloud_contract::DraftState {
    match project.refs.state(versions, branch, head) {
        DraftState::Open => aula_cloud_contract::DraftState::Open,
        DraftState::Published => aula_cloud_contract::DraftState::Published,
        DraftState::Closed => aula_cloud_contract::DraftState::Closed,
    }
}

/// Whether the page offers Retry: the newest build is ended.
fn retryable(builds: &[Build]) -> bool {
    newest(builds).is_none_or(|build| !build.is_active())
}

/// Each draft, the one with the newest commit first.
pub async fn drafts(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    (): (),
) -> Result<BranchesProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let versions = project.versions()?;
    let names = app.server.draft_names(&project.id).await?;
    let mut branches = Vec::new();
    for (branch, head) in project.refs.branches().filter(|(branch, _)| *branch != "main") {
        let builds = app.server.builds_of(&project.id, head.as_str()).await?;
        let commit = reading(|| project.commit(head))?;
        let time = commit.map(|commit| iso_time(commit.author.time)).unwrap_or_default();
        branches.push(BranchRow {
            name: name_of(&names, branch),
            branch: branch.to_owned(),
            state: state_of(&project, &versions, branch, head),
            check: app.server.check(&builds)?,
            updated: relative_time(&time),
            time,
        });
    }
    // The branches are in the order of their names, and the sort keeps it for the same time.
    branches.sort_by(|a, b| b.time.cmp(&a.time));
    let head = view.head_of(&project).await?;
    Ok(BranchesProps { bar: view.bar_of_project(), project: head, branches })
}

pub async fn draft(
    app: WebApp,
    request: Request,
    path: BranchPath,
    (): (),
) -> Result<BranchProps, Reply> {
    let view = View::of(&app, &request).await?;
    draft_page(&view, &path, None).await
}

/// The page of a draft. `refused` says why its action was refused.
pub async fn draft_page(
    view: &View,
    path: &BranchPath,
    refused: Option<String>,
) -> Result<BranchProps, Reply> {
    let server = &view.server;
    let project = view.project(&path.repository)?;
    let (repository, branch) = (&project.id, path.branch.as_str());
    if branch == "main" {
        return Err(redirect(project_href(repository)));
    }
    let head = project.refs.branch(branch).ok_or_else(|| missing("no draft at this link"))?;
    let commit = head.as_str();
    let versions = project.versions()?;
    let builds = server.builds_of(repository, commit).await?;
    let passed = current(&builds);
    let older = match passed {
        Some(_) => None,
        None => server.newest_passed(repository, branch).await?,
    };
    let current_videos = match passed.or(older.as_ref()) {
        Some(build) => server.tab_videos(build)?,
        None => None,
    };
    let published = match project.refs.main() {
        Some(main) => server.builds_of(repository, main.as_str()).await?,
        None => Vec::new(),
    };
    let published: HashMap<_, _> = server
        .videos(current(&published), None)?
        .into_iter()
        .map(|video| (video.video, video.link))
        .collect();
    let videos = server.videos(passed, Some(commit))?.into_iter();
    let href = |video: &str| Some(video_href(repository, branch, video));
    let changes = server.changes(&project, &versions, commit, None, href).await?;
    let author = reading(|| project.commit(head))?.map(|commit| commit.author);
    let squashed = reading(|| project.squashed(head, &versions))?;
    let version = versions
        .iter()
        .find(|version| version.draft == branch && version.source.as_str() == commit);
    let site = passed.map(|build| server.site(build)).transpose()?.flatten();
    Ok(BranchProps {
        bar: view.bar_in_project(repository, drafts_href(repository)),
        repository: repository.clone(),
        name: server.branch_name(repository, branch).await?,
        commit: commit.to_owned(),
        time: author.as_ref().map(|author| iso_time(author.time)).unwrap_or_default(),
        author: author.map(|author| author.name).unwrap_or_default(),
        state: state_of(&project, &versions, branch, head),
        version: version.map(|version| version.number),
        check: server.check(&builds)?,
        retryable: retryable(&builds),
        builds: builds.iter().map(|build| view.row_of(build, &versions)).collect(),
        commits: squashed.iter().map(squashed_of).collect(),
        videos: videos
            .map(|video| BranchVideo { main: published.get(&video.video).cloned(), video })
            .collect(),
        current: current_videos,
        changes_from: changes_from(
            &versions,
            changes.as_ref().and_then(|changes| changes.base.as_deref()),
        ),
        changes,
        refused,
        behind: behind(server, site.as_ref()),
        branch: branch.to_owned(),
    })
}

/// The diff of one video of a draft.
pub async fn video(
    app: WebApp,
    request: Request,
    path: BranchVideoPath,
    (): (),
) -> Result<VideoDiffProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let (repository, branch) = (&project.id, &path.branch);
    if branch == "main" {
        return Err(redirect(project_href(repository)));
    }
    let head = project.refs.branch(branch).ok_or_else(|| missing("no draft at this link"))?;
    let versions = project.versions()?;
    let href = |video: &str| Some(video_href(repository, branch, video));
    let changes = app.server.changes(&project, &versions, head.as_str(), None, href).await?;
    let changes = changes.ok_or_else(|| missing("the changes show when the build passes"))?;
    let video = changes.videos.iter().find(|video| video.id == path.video).cloned();
    let video = video.ok_or_else(|| missing(format!("this draft has no video {}", path.video)))?;
    let builds = app.server.builds_of(repository, head.as_str()).await?;
    let name = app.server.branch_name(repository, branch).await?;
    Ok(VideoDiffProps {
        bar: view.bar_in_project(repository, project_href(repository)),
        repository: repository.clone(),
        video,
        check: app.server.check(&builds)?,
        from: DiffFrom { kind: DiffFromKind::Draft, name, href: draft_href(repository, branch) },
        base: changes_from(&versions, changes.base.as_deref()),
        changes,
    })
}

/// The history of a branch, newest first.
pub async fn commits(
    app: WebApp,
    request: Request,
    path: BranchPath,
    (): (),
) -> Result<CommitsProps, Reply> {
    commits_page(&View::of(&app, &request).await?, &path, 0).await
}

/// The first commits of the history of a branch: `shown`, and the next ones.
pub async fn commits_page(
    view: &View,
    path: &BranchPath,
    shown: usize,
) -> Result<CommitsProps, Reply> {
    let server = &view.server;
    let project = view.project(&path.repository)?;
    if project.refs.branch(&path.branch).is_none() {
        return Err(missing("no draft at this link"));
    }
    let count = shown.saturating_add(COMMITS);
    let mut log = reading(|| project.log(&path.branch, 0, count.saturating_add(1)))?;
    let has_more = log.len() > count;
    log.truncate(count);
    let mut commits = Vec::new();
    for commit in log {
        let builds = server.builds_of(&project.id, commit.id.as_str()).await?;
        commits.push(row_of(&commit, server.check(&builds)?));
    }
    Ok(CommitsProps {
        bar: view.bar_in_project(&project.id, project_href(&project.id)),
        name: server.branch_name(&project.id, &path.branch).await?,
        repository: project.id,
        repository_name: project.name,
        branch: path.branch.clone(),
        commits,
        has_more,
    })
}

fn row_of(commit: &aula_git_server::Commit, check: aula_cloud_contract::Check) -> CommitRow {
    CommitRow {
        hash: commit.id.to_string(),
        message: commit.message.clone(),
        author: commit.author.name.clone(),
        time: iso_time(commit.author.time),
        check,
    }
}

/// A number of a link as a count: `None` when it is not one.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "the number is whole, and in the range of a count"
)]
pub fn whole(number: f64) -> Option<usize> {
    const MAX: f64 = 9_007_199_254_740_991.0;
    (number.fract() == 0.0 && (0.0..=MAX).contains(&number)).then_some(number as usize)
}

pub async fn commit(
    app: WebApp,
    request: Request,
    path: CommitPath,
    (): (),
) -> Result<CommitProps, Reply> {
    let view = View::of(&app, &request).await?;
    let server = &app.server;
    let project = view.project(&path.repository)?;
    let id = CommitId::parse(&path.commit).ok_or_else(|| missing("not found"))?;
    let commit = reading(|| project.commit(&id))?;
    let commit = commit.ok_or_else(|| missing("no commit at this link"))?;
    let versions = project.versions()?;
    let builds = server.builds_of(&project.id, id.as_str()).await?;
    let passed = current(&builds);
    let branch = newest(&builds).map(|build| build.branch.clone());
    let name = match &branch {
        Some(branch) => Some(server.branch_name(&project.id, branch).await?),
        None => None,
    };
    let changes = server.changes(&project, &versions, id.as_str(), None, |_| None).await?;
    let site = passed.map(|build| server.site(build)).transpose()?.flatten();
    Ok(CommitProps {
        bar: view.bar_in_project(&project.id, project_href(&project.id)),
        name,
        branch,
        commit: CommitDetail {
            commit: row_of(&commit, server.check(&builds)?),
            videos: links_of(server.videos(passed, Some(id.as_str()))?),
            builds: builds.iter().map(|build| view.row_of(build, &versions)).collect(),
        },
        changes,
        behind: behind(server, site.as_ref()),
        retryable: retryable(&builds),
        repository: project.id,
    })
}
