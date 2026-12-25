//! The drafts of a project and their commits: the list, the page of a draft, the diff of a video of
//! it, the commits of a branch, and the page of a commit.

use aula_cloud_contract::{
    BranchPath, BranchProps, BranchRow, BranchVideo, BranchVideoPath, BranchesProps, BuildState,
    Check, CommitBuild, CommitDetail, CommitPath, CommitProps, CommitRow, CommitsProps, DiffFrom,
    DiffFromKind, DraftState, ListedBuild, ProjectPath, Squashed, TopBarDraft, TopBarLevel,
    VideoDiffProps,
};
use aula_cloud_s2s_contract::{Commit, CommitId, Version};
use aula_cloud_store::iso;
use aula_cloud_store::projects::{Address, Project};
use aula_cloud_store::records::{Build, DraftRow, ShownBuild, current, newest, not_publishable};
use aula_inertia::{Reply, Request, redirect};

use super::WebApp;
use super::builds::listed;
use super::changes::base_of;
use super::history::history_href;
use super::view::{
    View, drafts_href, head as titled, info, iso_time, links_of, missing, project_href,
    relative_time,
};
use crate::answer::Failure;
use crate::builds::errors;
use crate::comments::{DraftSaid, takes};
use crate::server::Server;
use crate::sites::SiteVideo;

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

/// The draft of a build of the branch `branch`: its state and its page. `None` for a build of `main`.
pub async fn draft_of(
    server: &Server,
    project: &Project,
    branch: &str,
) -> sqlx::Result<Option<TopBarDraft>> {
    let draft = server.store.draft(&project.id, branch).await?;
    let href = draft_href(&project.address, branch);
    Ok(draft.map(|draft| TopBarDraft { state: draft.state(), href }))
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
async fn branch_with(
    server: &Server,
    project: &Project,
    commit: &CommitId,
) -> Result<Option<String>, Failure> {
    let versions = server.git.versions(&project.id).await?;
    if versions.iter().any(|version| version.commit == *commit) {
        return Ok(Some("main".to_owned()));
    }
    let has = |version: &&Version| version.squashed.iter().any(|one| one.commit == *commit);
    if let Some(version) = versions.iter().find(has) {
        return Ok(Some(version.draft.clone()));
    }
    server.git.branch_with(&project.id, commit).await
}

/// Whether the page of a commit offers Retry: its newest build is ended, or it has none and is the head of a branch.
/// An archived project takes no build.
pub fn retryable(project: &Project, builds: &[Build], is_head: bool) -> bool {
    let possible = newest(builds).map_or(is_head, |build| !build.is_active());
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
    let mut branches = Vec::new();
    for draft in app.server.drafts(&project.id).await? {
        let builds = app.server.store.builds_of(&project.id, draft.head.as_str()).await?;
        branches.push(BranchRow {
            state: draft.state(),
            check: app.server.check(&builds).await?,
            author: draft.pushed_by.unwrap_or_default(),
            updated: relative_time(draft.pushed_at),
            time: iso(draft.pushed_at),
            name: draft.name,
            branch: draft.branch,
        });
    }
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
    let draft = server.store.draft(id, branch).await?;
    let draft = draft.ok_or_else(|| missing("no draft at this link"))?;
    let (head, state) = (&draft.head, draft.state());
    let commit = head.as_str();
    let versions = server.store.versions(id).await?;
    let builds = server.store.builds_of(id, commit).await?;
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
    let main = |video: &str| published.as_ref().and_then(|main| main.site.video(video));
    let videos = of_head.into_iter().flat_map(|passed| &passed.site.videos);
    let videos = server.commit_videos(address, videos, commit).into_iter();
    let videos = videos.map(|video| {
        let main = main(&video.video).map(|main| server.watch_link(&main.link_id));
        BranchVideo { main, video }
    });
    let videos = videos.collect();
    let new_link = |video: &&SiteVideo| {
        matches!(state, DraftState::Open)
            && main(&video.id).is_some_and(|main| main.link_id != video.link_id)
    };
    let new_links = of_head.into_iter().flat_map(|passed| &passed.site.videos).filter(new_link);
    let new_links = new_links.map(|video| video.title.clone()).collect();
    let href = |video: &str| Some(video_href(address, branch, video));
    let base = base_of(server, &project, &versions, head).await?;
    let published = server.said_of(published.as_ref().map(|published| &published.build)).await?;
    let before = &server.before(&project, &base, published, None).await?;
    let changes = server.changes_from(&project, (&base, before.base()), said, commit, href);
    let version = draft.version.as_ref();
    let of = DraftSaid {
        branch,
        commit: head,
        version: version.map(|(_, commit)| commit),
        said,
        before,
    };
    let comments = server.draft_comments(&project, &of, None).await?;
    // The commits of a published draft are in its version.
    let squashed = match version {
        Some((_, main)) => {
            let mut versions = server.git.versions(id).await?.into_iter();
            let version = versions.find(|version| version.commit == *main);
            version.ok_or_else(|| Failure::from(format!("git has no version {main}")))?.squashed
        }
        None => server.git.squashed(id, head).await?,
    };
    let threads = server.threads(id, branch).await?;
    let open_threads = threads.iter().filter(|thread| thread.open).count();
    let takes_comment = takes(&project, Some(&draft)).writes();
    let not_publishable = not_publishable(&draft, ShownBuild::of(&builds), open_threads);
    let (commits, mut listed_builds) = view.squashed_commits(&project, &squashed).await?;
    listed_builds.sort_by(|a, b| b.build.created_at.cmp(&a.build.created_at));
    Ok(BranchProps {
        head: titled(&[&draft.name, &project.name]),
        bar: view.bar_in_project(&project, drafts_href(address)),
        address: address.to_string(),
        commit: commit.to_owned(),
        time: iso(draft.pushed_at),
        author: draft.pushed_by.unwrap_or_default(),
        closed: draft.closed.filter(|_| matches!(state, DraftState::Closed)),
        state,
        version: draft.version.as_ref().map(|(number, _)| *number),
        check: server.check(&builds).await?,
        retryable: retryable(&project, &builds, true),
        builds: listed_builds,
        commits,
        commit_count: squashed.len(),
        videos,
        new_links,
        current: current_videos,
        changes,
        base,
        comments,
        threads,
        takes_comment,
        not_publishable,
        refused,
        info: shown.as_ref().map(|shown| info(&shown.site)),
        name: draft.name,
        branch: draft.branch,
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
    let draft = app.server.store.draft(&project.id, branch).await?;
    let DraftRow { head, name, .. } = draft.ok_or_else(|| missing("no draft at this link"))?;
    let versions = app.server.store.versions(&project.id).await?;
    let href = |video: &str| Some(video_href(address, branch, video));
    let base = base_of(&app.server, &project, &versions, &head).await?;
    let said = app.server.said(&project.id, head.as_str()).await?;
    let changes = app.server.changes(&project, &base, said.as_ref(), head.as_str(), href).await?;
    let changes = changes.ok_or_else(|| missing("the changes show when the build passes"))?;
    let video = changes.videos.iter().find(|video| video.id == path.video).cloned();
    let video = video.ok_or_else(|| missing(format!("this draft has no video {}", path.video)))?;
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
    let name = match path.branch.as_str() {
        "main" => server.latest(&project.id).await?.map(|_| "main".to_owned()),
        branch => server.store.draft(&project.id, branch).await?.map(|draft| draft.name),
    };
    let name = name.ok_or_else(|| missing("no draft at this link"))?;
    let count = shown.saturating_add(COMMITS);
    let log = server.git.log(&project.id, &path.branch, 0, None).await?;
    let first = log.get(..count).unwrap_or(&log);
    let versions = server.git.versions(&project.id).await?;
    let (commits, _) = with_builds(server, &project, &versions, first).await?;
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
        let builds = server.store.builds_of(&project.id, commit.id.as_str()).await?;
        let row = row_of(commit, versions, server.check(&builds).await?);
        listed_builds.extend(builds.iter().map(|build| listed(project, build)));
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
        squashed: &[aula_cloud_s2s_contract::Squashed],
    ) -> Result<(Vec<CommitRow>, Vec<ListedBuild>), Failure> {
        if !self.person.code_mode {
            return Ok((Vec::new(), Vec::new()));
        }
        let git = &self.server.git;
        let mut commits = Vec::new();
        for squashed in squashed.iter().rev().take(COMMITS) {
            commits.extend(git.commit(&project.id, &squashed.commit).await?);
        }
        let versions = git.versions(&project.id).await?;
        with_builds(&self.server, project, &versions, &commits).await
    }
}

fn row_of(commit: &Commit, versions: &[Version], check: Option<Check>) -> CommitRow {
    let (subject, body) = commit.subject_and_body();
    CommitRow {
        hash: commit.id.to_string(),
        subject,
        body,
        author: commit.person(versions).to_owned(),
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
    view: View,
    _: Request,
    path: CommitPath,
    (): (),
) -> Result<CommitProps, Reply> {
    let server = &app.server;
    let project = view.project(&path.address).await?;
    let id = CommitId::parse(&path.commit).ok_or_else(|| missing("not found"))?;
    let commit = server.git.commit(&project.id, &id).await?;
    let commit = commit.ok_or_else(|| missing("no commit at this link"))?;
    let builds = server.store.builds_of(&project.id, id.as_str()).await?;
    let passed = server.passed(current(&builds)).await?;
    let said = server.said_of(current(&builds)).await?;
    let branch = match newest(&builds) {
        Some(build) => build.branch.clone(),
        None => branch_with(server, &project, &id)
            .await?
            .ok_or_else(|| missing("no commit at this link"))?,
    };
    let draft = server.store.draft(&project.id, &branch).await?;
    let name = draft.as_ref().map_or(&branch, |draft| &draft.name).clone();
    let versions = server.store.versions(&project.id).await?;
    let is_head = match &draft {
        Some(draft) => draft.head == id,
        None => versions.first().is_some_and(|version| version.commit == id),
    };
    // The newest commit of the draft, when it is another one.
    let newest = draft
        .filter(|_| !is_head)
        .map(|draft| Squashed { commit: draft.head.to_string(), subject: draft.subject });
    let base = base_of(server, &project, &versions, &id).await?;
    let changes = server.changes(&project, &base, said.as_ref(), id.as_str(), |_| None).await?;
    let videos = passed.iter().flat_map(|passed| &passed.site.videos);
    let of_git = server.git.versions(&project.id).await?;
    let row = row_of(&commit, &of_git, server.check(&builds).await?);
    let mut attempts = Vec::new();
    for (row, build) in View::rows_of(&project, &builds).into_iter().zip(&builds) {
        let ended = build.state != BuildState::Passed && !build.is_active();
        let errors = if ended {
            errors(server.store.result(build).await?.as_ref()).to_vec()
        } else {
            Vec::new()
        };
        attempts.push(CommitBuild { build: row, errors });
    }
    Ok(CommitProps {
        bar: view.bar_in_level(&project, level_of(&project, &branch, &name)),
        head: titled(&[&row.subject, &project.name]),
        name,
        newest,
        branch,
        commit: CommitDetail {
            commit: row,
            parent: commit.parents.first().map(ToString::to_string),
            videos: links_of(server.commit_videos(&project.address, videos, id.as_str())),
            builds: attempts,
        },
        changes,
        base,
        info: passed.as_ref().map(|passed| info(&passed.site)),
        retryable: retryable(&project, &builds, is_head),
        address: project.address.to_string(),
    })
}
