//! The drafts of a project and their commits: the list, the page of a draft, the diff of a video of
//! it, the commits of a branch, and the page of a commit.

use std::io;

use aula_cloud_contract::{
    BranchPath, BranchProps, BranchRow, BranchVideo, BranchVideoPath, BranchesProps, BuildState,
    Check, CommitBuild, CommitDetail, CommitPath, CommitProps, CommitRow, CommitsProps, DiffFrom,
    DiffFromKind, ListedBuild, ProjectPath, Squashed, TopBarDraft, TopBarLevel, VideoDiffProps,
};
use aula_git_server::{Commit, CommitId, DraftState, Version};
use aula_inertia::{Reply, Request, redirect};

use super::WebApp;
use super::changes::base_of;
use super::history::history_href;
use super::view::{
    Project, View, drafts_href, head as titled, info, iso_time, links_of, missing, project_href,
    reading, relative_time, subject_and_body, time_of,
};
use crate::answer::Failure;
use crate::builds::errors;
use crate::comments::DraftSaid;
use crate::projects::Address;
use crate::records::{Build, current, name_of, newest};
use crate::server::Server;

/// The commits of the page of the commits of a branch, those that **Show more** adds, and the most commits of the page of
/// a draft or of a version.
const COMMITS: usize = 30;

pub fn draft_href(address: &Address, branch: &str) -> String {
    let path = BranchPath { address: address.to_string(), branch: branch.to_owned() };
    aula_cloud_contract::DRAFT.href(&path, &())
}

fn video_href(address: &Address, branch: &str, video: &str) -> String {
    let (address, branch) = (address.to_string(), branch.to_owned());
    let path = BranchVideoPath { address, video: video.to_owned(), branch };
    aula_cloud_contract::DRAFT_VIDEO.href(&path, &())
}

/// The state of a draft.
pub fn state_of(
    project: &Project,
    branch: &str,
    head: &CommitId,
) -> aula_cloud_contract::DraftState {
    match project.refs.state(branch, head) {
        DraftState::Open => aula_cloud_contract::DraftState::Open,
        DraftState::Published => aula_cloud_contract::DraftState::Published,
        DraftState::Closed => aula_cloud_contract::DraftState::Closed,
    }
}

/// The draft of a build of the branch `branch`: its state and its page. `None` for a build of `main`.
pub fn draft_of(project: &Project, branch: &str) -> Option<TopBarDraft> {
    let head = project.refs.branch(branch).filter(|_| branch != "main")?;
    let state = state_of(project, branch, head);
    Some(TopBarDraft { state, href: draft_href(&project.address, branch) })
}

/// The level above the pages of the branch `branch` with the name `name`: its draft, or History for `main`.
pub fn level_of(project: &Project, branch: &str, name: &str) -> TopBarLevel {
    let address = &project.address;
    match branch {
        "main" => TopBarLevel { title: "History".to_owned(), href: history_href(address) },
        _ => TopBarLevel { title: name.to_owned(), href: draft_href(address, branch) },
    }
}

/// The branch of a commit with no build: `main` for a version, the draft that a version published, or else a
/// draft that has the commit. `None`: no branch has it.
fn branch_with(
    project: &Project,
    versions: &[Version],
    commit: &CommitId,
) -> io::Result<Option<String>> {
    if versions.iter().any(|version| version.commit == *commit) {
        return Ok(Some("main".to_owned()));
    }
    let has = |version: &&Version| version.squashed.iter().any(|one| one.commit == *commit);
    if let Some(version) = versions.iter().find(has) {
        return Ok(Some(version.draft.clone()));
    }
    reading(|| project.branch_with(commit))
}

/// Whether the page of `commit` offers Retry: its newest build is ended, or it has none and is the head of a branch.
/// An archived project takes no build.
pub fn retryable(project: &Project, commit: &CommitId, builds: &[Build]) -> bool {
    let possible = match newest(builds) {
        Some(build) => !build.is_active(),
        None => project.branch_at(commit.as_str()).is_some(),
    };
    possible && project.archived.is_none()
}

/// Each draft, the one with the newest commit first.
pub async fn drafts(
    app: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    (): (),
) -> Result<BranchesProps, Reply> {
    let project = view.project(&path.address).await?;
    let (names, versions) = (app.server.draft_names(&project.id).await?, project.versions()?);
    let mut branches = Vec::new();
    for (branch, head) in project.drafts() {
        let builds = app.server.builds_of(&project.id, head.as_str()).await?;
        let commit = reading(|| project.commit(head))?;
        let (author, time) = by_of(commit.as_ref(), &versions);
        let updated = commit.map(|commit| relative_time(time_of(commit.author.time)));
        branches.push(BranchRow {
            name: name_of(&names, branch),
            branch: branch.to_owned(),
            state: state_of(&project, branch, head),
            check: app.server.check(&builds).await?,
            author,
            updated: updated.unwrap_or_default(),
            time,
        });
    }
    // The branches are in the order of their names, and the sort keeps it for the same time.
    branches.sort_by(|a, b| b.time.cmp(&a.time));
    let head = view.head_of(&project).await?;
    Ok(BranchesProps {
        bar: view.bar_of_project(&project),
        head: titled(&["Drafts", &project.name]),
        project: head,
        branches,
    })
}

pub async fn draft(
    _: WebApp,
    view: View,
    _: Request,
    path: BranchPath,
    (): (),
) -> Result<BranchProps, Reply> {
    draft_page(&view, &path, None).await
}

/// The page of a draft. `refused` says which action was refused and why.
pub async fn draft_page(
    view: &View,
    path: &BranchPath,
    refused: Option<String>,
) -> Result<BranchProps, Reply> {
    let server = &view.server;
    let project = view.project(&path.address).await?;
    let (id, address, branch) = (&project.id, &project.address, path.branch.as_str());
    if branch == "main" {
        return Err(redirect(project_href(address)));
    }
    let head = project.refs.branch(branch).ok_or_else(|| missing("no draft at this link"))?;
    let commit = head.as_str();
    let versions = project.versions()?;
    let builds = server.builds_of(id, commit).await?;
    let passed = current(&builds);
    let older = match passed {
        Some(_) => None,
        None => server.newest_passed(id, branch).await?,
    };
    let shown = server.passed(passed.or(older.as_ref())).await?;
    let said = server.said_of(shown.as_ref().map(|shown| &shown.build)).await?;
    let current_videos = shown.as_ref().zip(said.as_ref());
    let current_videos =
        current_videos.map(|(shown, said)| server.tab_videos(address, shown, said)).transpose()?;
    // An older build of the draft is not of this commit.
    let of_head = shown.as_ref().filter(|_| passed.is_some());
    let said = said.as_ref().filter(|_| passed.is_some());
    let published = server.published(&project).await?;
    let main = |video: &str| {
        published.as_ref()?.site.video(video).map(|_| server.video_link(address, None, video))
    };
    let videos = of_head.into_iter().flat_map(|passed| &passed.site.videos);
    let videos = server.videos(address, videos, Some(commit)).into_iter();
    let href = |video: &str| Some(video_href(address, branch, video));
    let base = base_of(&project, &versions, head)?;
    let published = server.said_of(published.as_ref().map(|published| &published.build)).await?;
    let before = &server.before(&project, &base, published).await?;
    let changes = server.changes_from(&project, (&base, before.base()), said, commit, href);
    let of = DraftSaid { branch, commit: head, versions: &versions, said, before };
    let comments = server.draft_comments(&project, &of, None).await?;
    let (author, time) = by_of(reading(|| project.commit(head))?.as_ref(), &versions);
    let version = versions.iter().find(|version| version.draft == branch);
    // The commits of a published draft are in its version.
    let squashed = match version {
        Some(version) => version.squashed.clone(),
        None => reading(|| project.squashed(head, &versions))?,
    };
    let (commits, mut listed_builds) =
        view.squashed_commits(&project, &versions, &squashed).await?;
    listed_builds.sort_by(|a, b| b.build.created_at.cmp(&a.build.created_at));
    let name = server.branch_name(id, branch).await?;
    Ok(BranchProps {
        head: titled(&[&name, &project.name]),
        name,
        bar: view.bar_in_project(&project, drafts_href(address)),
        address: address.to_string(),
        commit: commit.to_owned(),
        time,
        author,
        state: state_of(&project, branch, head),
        closed: server.closed_by(&project, branch, head).await?,
        version: version.map(|version| version.number),
        check: server.check(&builds).await?,
        retryable: retryable(&project, head, &builds),
        builds: listed_builds,
        commits,
        commit_count: squashed.len(),
        videos: videos.map(|video| BranchVideo { main: main(&video.video), video }).collect(),
        current: current_videos,
        changes,
        base,
        comments,
        threads: server.threads(id, branch).await?,
        refused,
        info: shown.as_ref().map(|shown| info(&shown.site)),
        branch: branch.to_owned(),
    })
}

/// The diff of one video of a draft.
pub async fn video(
    app: WebApp,
    view: View,
    _: Request,
    path: BranchVideoPath,
    (): (),
) -> Result<VideoDiffProps, Reply> {
    let project = view.project(&path.address).await?;
    let (address, branch) = (&project.address, &path.branch);
    if branch == "main" {
        return Err(redirect(project_href(address)));
    }
    let head = project.refs.branch(branch).ok_or_else(|| missing("no draft at this link"))?;
    let versions = project.versions()?;
    let href = |video: &str| Some(video_href(address, branch, video));
    let base = base_of(&project, &versions, head)?;
    let said = app.server.said(&project.id, head.as_str()).await?;
    let changes = app.server.changes(&project, &base, said.as_ref(), head.as_str(), href).await?;
    let changes = changes.ok_or_else(|| missing("the changes show when the build passes"))?;
    let video = changes.videos.iter().find(|video| video.id == path.video).cloned();
    let video = video.ok_or_else(|| missing(format!("this draft has no video {}", path.video)))?;
    let name = app.server.branch_name(&project.id, branch).await?;
    Ok(VideoDiffProps {
        head: titled(&[&format!("Changes of {}", video.title), &project.name]),
        bar: view.bar_in_project(&project, project_href(address)),
        address: address.to_string(),
        video,
        from: DiffFrom { kind: DiffFromKind::Draft, name, href: draft_href(address, branch) },
        base,
        changes,
    })
}

/// The commits of a branch, newest first.
pub async fn commits(
    _: WebApp,
    view: View,
    _: Request,
    path: BranchPath,
    (): (),
) -> Result<CommitsProps, Reply> {
    commits_page(&view, &path, 0).await
}

/// The first commits of a branch: `shown`, and the next ones.
pub async fn commits_page(
    view: &View,
    path: &BranchPath,
    shown: usize,
) -> Result<CommitsProps, Reply> {
    let server = &view.server;
    let project = view.project(&path.address).await?;
    if project.refs.branch(&path.branch).is_none() {
        return Err(missing("no draft at this link"));
    }
    let count = shown.saturating_add(COMMITS);
    let versions = project.versions()?;
    let log = reading(|| project.log(&path.branch, 0, usize::MAX))?;
    let first = log.get(..count).unwrap_or(&log);
    let (commits, _) = with_builds(server, &project, &versions, first).await?;
    let name = server.branch_name(&project.id, &path.branch).await?;
    let title = match path.branch.as_str() {
        "main" => "Published versions".to_owned(),
        _ => format!("Commits of {name}"),
    };
    Ok(CommitsProps {
        bar: view.bar_in_level(&project, level_of(&project, &path.branch, &name)),
        head: titled(&[&title, &project.name]),
        name,
        address: project.address.to_string(),
        project_name: project.name,
        branch: path.branch.clone(),
        commits,
        total: log.len(),
    })
}

/// The rows of `commits`, and all their builds.
async fn with_builds(
    server: &Server,
    project: &Project,
    versions: &[Version],
    commits: &[Commit],
) -> Result<(Vec<CommitRow>, Vec<ListedBuild>), Failure> {
    let (mut rows, mut listed_builds) = (Vec::new(), Vec::new());
    for commit in commits {
        let builds = server.builds_of(&project.id, commit.id.as_str()).await?;
        let row = row_of(commit, versions, server.check(&builds).await?);
        listed_builds.extend(builds.iter().map(|build| ListedBuild {
            build: View::row_of(&project.address, &project.name, build, versions),
            subject: row.subject.clone(),
        }));
        rows.push(row);
    }
    Ok((rows, listed_builds))
}

impl View {
    /// The newest commits of `squashed`, newest first, and all their builds. Nothing with code mode off:
    /// the page does not show them.
    pub async fn squashed_commits(
        &self,
        project: &Project,
        versions: &[Version],
        squashed: &[aula_git_server::Squashed],
    ) -> Result<(Vec<CommitRow>, Vec<ListedBuild>), Failure> {
        if !self.person.code_mode {
            return Ok((Vec::new(), Vec::new()));
        }
        let first = squashed.iter().rev().take(COMMITS);
        let commits = first.map(|squashed| project.commit(&squashed.commit));
        let commits = reading(|| commits.collect::<io::Result<Vec<_>>>())?;
        let commits: Vec<_> = commits.into_iter().flatten().collect();
        with_builds(&self.server, project, versions, &commits).await
    }
}

/// The checked person and the time of the head of a draft.
fn by_of(commit: Option<&Commit>, versions: &[Version]) -> (String, String) {
    let by =
        commit.map(|commit| (commit.person(versions).to_owned(), iso_time(commit.author.time)));
    by.unwrap_or_default()
}

fn row_of(commit: &Commit, versions: &[Version], check: Option<Check>) -> CommitRow {
    let (subject, body) = subject_and_body(&commit.message);
    CommitRow {
        hash: commit.id.to_string(),
        subject,
        body,
        author: commit.person(versions).to_owned(),
        time: iso_time(commit.author.time),
        check,
    }
}

/// The newest commit of the draft `branch`, when it is not `commit`.
fn newer(project: &Project, branch: &str, commit: &CommitId) -> io::Result<Option<Squashed>> {
    let head = project.refs.branch(branch).filter(|head| branch != "main" && *head != commit);
    let newest = head.map_or(Ok(None), |head| reading(|| project.commit(head)))?;
    Ok(newest.map(|newest| Squashed {
        commit: newest.id.to_string(),
        subject: subject_and_body(&newest.message).0,
    }))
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
    view: View,
    _: Request,
    path: CommitPath,
    (): (),
) -> Result<CommitProps, Reply> {
    let server = &app.server;
    let project = view.project(&path.address).await?;
    let id = CommitId::parse(&path.commit).ok_or_else(|| missing("not found"))?;
    let commit = reading(|| project.commit(&id))?;
    let commit = commit.ok_or_else(|| missing("no commit at this link"))?;
    let versions = project.versions()?;
    let builds = server.builds_of(&project.id, id.as_str()).await?;
    let passed = server.passed(current(&builds)).await?;
    let said = server.said_of(current(&builds)).await?;
    let branch = match newest(&builds) {
        Some(build) => build.branch.clone(),
        None => branch_with(&project, &versions, &id)?
            .ok_or_else(|| missing("no commit at this link"))?,
    };
    let name = server.branch_name(&project.id, &branch).await?;
    let base = base_of(&project, &versions, &id)?;
    let changes = server.changes(&project, &base, said.as_ref(), id.as_str(), |_| None).await?;
    let videos = passed.iter().flat_map(|passed| &passed.site.videos);
    let row = row_of(&commit, &versions, server.check(&builds).await?);
    let mut attempts = Vec::new();
    for (row, build) in View::rows_of(&project, &builds, &versions).into_iter().zip(&builds) {
        let ended = build.state != BuildState::Passed && !build.is_active();
        let errors =
            if ended { errors(server.result(build).await?.as_ref()).to_vec() } else { Vec::new() };
        attempts.push(CommitBuild { build: row, errors });
    }
    Ok(CommitProps {
        bar: view.bar_in_level(&project, level_of(&project, &branch, &name)),
        head: titled(&[&row.subject, &project.name]),
        name,
        newest: newer(&project, &branch, &id)?,
        branch,
        commit: CommitDetail {
            commit: row,
            parent: commit.parents.first().map(ToString::to_string),
            videos: links_of(server.videos(&project.address, videos, Some(id.as_str()))),
            builds: attempts,
        },
        changes,
        base,
        info: passed.as_ref().map(|passed| info(&passed.site)),
        retryable: retryable(&project, &id, &builds),
        address: project.address.to_string(),
    })
}
