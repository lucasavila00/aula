//! The drafts of a project and their commits: the list, the page of a draft, the diff of a video of
//! it, the commits of a branch, and the page of a commit.

use aula_cloud_contract::{
    Base, BranchPath, BranchProps, BranchRow, BranchVideoPath, BranchesProps, Changes, Check,
    CommitBuild, CommitDetail, CommitPath, CommitProps, CommitRow, CommitsProps, DiffFrom,
    DiffFromKind, DraftIssue, DraftState, OrgDraftsProps, OrgPath, ProjectPath, Revision, RunRow,
    SearchQuery, Squashed, Thread, TopBarLevel, VideoDiffProps,
};
use aula_cloud_s2s_contract::{
    BranchOf, Call, Commit, CommitId, Log, OneCommit, SquashedBy, VersionCommits,
};
use aula_cloud_store::iso;
use aula_cloud_store::projects::Project;
use aula_cloud_store::records::{
    self, Build, DraftRow, NotPublishable, ShownBuild, VersionRow, current, missing_version,
    newest, not_publishable,
};
use aula_cloud_store::runs::OverLimit;
use aula_cloud_store::stored::SiteFile;
use aula_cloud_store::tasks::Waits;
use aula_contract::SiteVideo;
use aula_inertia::{Reply, Request, failure, redirect};
use axum::http::StatusCode;

use super::WebApp;
use super::changes::{Before, base_of};
use super::history::history_href;
use super::runs::rows_of;
use super::view::{
    Passed, View, drafts_href, info, iso_time, missing, page_head, path_of, project_href,
    relative_time, tab_videos,
};
use crate::answer::Failure;
use crate::builds::errors;
use crate::issues::{DraftSaid, takes};
use crate::paging::page;
use crate::revisions::ready;
use crate::server::Server;

/// The most commits of the page of a draft or of a version.
const COMMITS: usize = 30;
/// What a person reads on the page of the changes of a video whose build did not pass.
pub const NO_CHANGES: &str = "the changes show when the videos are ready";
/// The most commits that the page of the commits of a branch shows at a time.
const ROWS_OF_PAGE: usize = 10;

pub fn draft_href(project: &Project, branch: &str) -> String {
    let ProjectPath { org, address } = path_of(project);
    let path = BranchPath { org, address, branch: branch.to_owned() };
    aula_cloud_contract::DRAFT.href(&path, &())
}

fn video_href(project: &Project, branch: &str, video: &str) -> String {
    let (ProjectPath { org, address }, branch) = (path_of(project), branch.to_owned());
    let path = BranchVideoPath { org, address, video: video.to_owned(), branch };
    aula_cloud_contract::DRAFT_VIDEO_CHANGES.href(&path, &())
}

/// The level above the pages of the branch `branch` with the name `name`: its draft, or History for `main`.
pub fn level_of(project: &Project, branch: &str, name: &str) -> TopBarLevel {
    match branch {
        "main" => TopBarLevel { title: "History".to_owned(), href: history_href(project) },
        _ => TopBarLevel { title: name.to_owned(), href: draft_href(project, branch) },
    }
}

/// Each draft, the one with the newest push first.
pub async fn drafts(
    app: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    _: SearchQuery,
) -> Result<BranchesProps, Reply> {
    let project = view.project(&path.address).await?;
    let rows = app.server.drafts(&project.id).await?;
    let branches = branch_rows(&view, &[&project], rows).await?;
    let head = view.head_of(&project).await?;
    Ok(BranchesProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["Drafts", &project.name]),
        project: head,
        branches,
    })
}

/// The open drafts of all the projects of the organization, the one with the newest push first. No draft is of an archived
/// project: nobody can change it.
pub async fn org_drafts(
    _: WebApp,
    view: View,
    _: Request,
    _: OrgPath,
    _: SearchQuery,
) -> Result<OrgDraftsProps, Reply> {
    let projects = view.server.unarchived_projects(&view.member.org.id).await?;
    let projects: Vec<&Project> = projects.iter().map(|project| &**project).collect();
    let ids: Vec<_> = projects.iter().map(|project| project.id.key().to_owned()).collect();
    let rows = view.server.open_drafts_of(&ids).await?;
    Ok(OrgDraftsProps {
        bar: view.bar_of_home(),
        head: page_head(&["Drafts"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        branches: branch_rows(&view, &projects, rows).await?,
    })
}

/// The rows of the drafts `drafts`, which are of `projects`.
async fn branch_rows(
    view: &View,
    projects: &[&Project],
    drafts: Vec<DraftRow>,
) -> Result<Vec<BranchRow>, Failure> {
    let mut rows = Vec::new();
    for draft in drafts {
        let project = projects.iter().find(|project| project.id == draft.project);
        let project = project.ok_or("a draft of the list is of another project")?;
        let newest = &draft.newest;
        let builds = view.server.store.builds_of(&project.id, newest.commit.as_str()).await?;
        rows.push(BranchRow {
            address: project.address.to_string(),
            project_name: project.name.clone(),
            state: draft.state(),
            revision: newest.number,
            check: view.check(&builds),
            updated: relative_time(newest.pushed_at),
            time: iso(newest.pushed_at),
            author: draft.newest.pushed_by.unwrap_or_default(),
            name: draft.name,
            branch: draft.branch,
        });
    }
    Ok(rows)
}

pub async fn draft(
    _: WebApp,
    view: View,
    request: Request,
    path: BranchPath,
    (): (),
) -> Result<BranchProps, Reply> {
    draft_page(&view, &request, &path, None).await
}

/// The facts of a draft. The page of the draft and the tool `draft` both read them.
pub struct DraftNow {
    /// The newest first, each with the runs of its build.
    pub revisions: Vec<(records::Revision, Vec<Build>)>,
    /// The versions of the project, the newest first.
    pub versions: Vec<VersionRow>,
    /// The number of the newest revision whose videos are ready, and its build.
    pub ready: Option<(i64, Passed)>,
    /// What the changes are from.
    pub base: Base,
    pub before: Before,
    /// `None` when the build of the newest revision or of the base did not pass.
    pub changes: Option<Changes>,
    pub issues: Vec<DraftIssue>,
    pub threads: Vec<Thread>,
    pub not_publishable: Option<NotPublishable>,
    /// Why the server does not start the build of the newest revision now.
    pub waits: Option<Waits>,
}

impl DraftNow {
    /// The newest revision, and the runs of its build.
    pub fn newest(&self) -> Result<&(records::Revision, Vec<Build>), Failure> {
        self.revisions.first().ok_or_else(|| "a draft has no revision".into())
    }

    /// The site of the newest revision, when its build passed.
    pub fn site(&self) -> Option<&SiteFile> {
        let newest = self.revisions.first()?.0.number;
        self.ready.as_ref().filter(|(number, _)| *number == newest).map(|(_, passed)| &passed.site)
    }
}

impl Server {
    /// The facts of `draft` now.
    pub async fn draft_now(
        &self,
        project: &Project,
        draft: &DraftRow,
    ) -> Result<DraftNow, Failure> {
        let (id, branch) = (&project.id, draft.branch.as_str());
        let revisions = self.store.revisions(id, branch).await?;
        let (newest, builds) = revisions.first().ok_or("a draft has no revision")?;
        let versions = self.store.versions(id).await?;
        let ready = match ready(&revisions) {
            Some((revision, build)) => {
                self.passed(Some(build)).await?.map(|passed| (revision.number, passed))
            }
            None => None,
        };
        // An older revision is not of the newest commit.
        let site = ready.as_ref().filter(|(number, _)| *number == newest.number);
        let site = site.map(|(_, passed)| &passed.site);
        let published = self.published(id).await?.map(|published| published.site);
        let base = base_of(self, project, &versions, &newest.commit).await?;
        let before = self.before(project, &base, published).await?;
        let href = |video: &str| Some(video_href(project, branch, video));
        let link = |video: &str| Some(self.revision_link(project, branch, newest.number, video));
        let changes = self.changes_from(project, (&base, before.base()), site, link, href).await?;
        let of = DraftSaid {
            branch,
            revision: newest.number,
            version: draft.version.as_ref().map(|(_, commit)| commit),
            site,
            before: &before,
        };
        let issues = self.draft_issues(project, &of, None).await?;
        let threads = self.threads(id, branch).await?;
        let open_threads = threads.iter().filter(|thread| thread.open).count();
        let missing_version = missing_version(versions.first(), base.commit());
        let not_publishable =
            not_publishable(draft, missing_version, ShownBuild::of(builds), open_threads);
        let limits = &self.settings.limits;
        let waits = if builds.is_empty() && draft.is_open() && project.archived.is_none() {
            self.store.waits(newest, limits.builds_per_person_per_hour).await?
        } else {
            None
        };
        Ok(DraftNow {
            waits,
            ready,
            changes,
            issues,
            threads,
            not_publishable,
            versions,
            base,
            before,
            revisions,
        })
    }
}

/// The page of a draft. `refused` says which action was refused and why.
pub async fn draft_page(
    view: &View,
    request: &Request,
    path: &BranchPath,
    refused: Option<String>,
) -> Result<BranchProps, Reply> {
    let server = &view.server;
    let project = view.project(&path.address).await?;
    let (id, branch) = (&project.id, path.branch.as_str());
    if branch == "main" {
        return Err(redirect(project_href(&project)));
    }
    let draft = server.store.draft(id, branch).await?;
    let draft = draft.ok_or_else(|| missing("no draft at this link"))?;
    let now = server.draft_now(&project, &draft).await?;
    let (newest, builds) = now.newest()?;
    let mut rows = Vec::new();
    for revision in &now.revisions {
        rows.push(view.revision(&project, branch, revision).await?);
    }
    let (head, state) = (&newest.commit, draft.state());
    let commit = head.as_str();
    let current_videos = now.ready.as_ref().map(|(number, shown)| {
        tab_videos(&project, shown, |video| server.revision_link(&project, branch, *number, video))
    });
    let published = now.before.published();
    let new_link = |video: &&SiteVideo| {
        matches!(state, DraftState::Open)
            && published
                .and_then(|main| main.video(&video.id))
                .is_some_and(|main| main.link_id != video.link_id)
    };
    let new_links = now.site().into_iter().flat_map(|site| &site.videos).filter(new_link);
    let new_links = new_links.map(|video| video.title.clone()).collect();
    let version = draft.version.as_ref();
    let takes_comment = takes(&project, Some(&draft)).writing().is_some();
    let code_changes = view.code_changes_from(request, &project, &now.base, head).await?;
    // The commits of a published draft are in its version.
    let repository = id.repository().clone();
    let squashed = match version {
        Some((_, main)) => {
            let call = VersionCommits { repository, commit: main.clone() };
            view.squashed(&project, &now.versions, call).await?
        }
        None => {
            let call = SquashedBy { repository, commit: head.clone() };
            view.squashed(&project, &now.versions, call).await?
        }
    };
    let errors = match ShownBuild::of(builds) {
        ShownBuild::Ended(build) if view.member.person.code_mode => {
            errors(server.report(build.report.as_deref()).await?.as_ref()).to_vec()
        }
        _ => Vec::new(),
    };
    Ok(BranchProps {
        head: page_head(&[&draft.name, &project.name]),
        bar: view.bar_in_project(&project, drafts_href(&project)),
        org: project.org.to_string(),
        address: project.address.to_string(),
        commit: commit.to_owned(),
        shown: now.ready.as_ref().map(|(number, _)| *number),
        newest: rows.remove(0),
        older: rows,
        closed: draft.closed.filter(|_| matches!(state, DraftState::Closed)),
        state,
        version: draft.version.as_ref().map(|(number, _)| *number),
        retry: view.retry_of(&project, builds).await?,
        waits: now.waits.map(|why| match why {
            Waits::NoPerson => "The person who pushed it must sign in first.".to_owned(),
            Waits::OverLimit(OverLimit { after, .. }) => {
                format!("It starts by itself after {after} UTC.")
            }
        }),
        errors,
        runs: squashed.runs,
        commits: squashed.commits,
        commit_count: squashed.count,
        new_links,
        current: current_videos,
        info: now.ready.as_ref().map(|(_, shown)| info(&shown.site)),
        changes: now.changes.map(|changes| view.shown_changes(changes)),
        base: now.base,
        code_changes,
        issues: now.issues,
        threads: now.threads,
        takes_comment,
        not_publishable: now.not_publishable.map(|why| why.to_string()),
        refused,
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
    let branch = &path.branch;
    if branch == "main" {
        return Err(redirect(project_href(&project)));
    }
    let draft = app.server.store.draft(&project.id, branch).await?;
    let DraftRow { newest: records::Revision { number, commit: head, .. }, name, .. } =
        draft.ok_or_else(|| missing("no draft at this link"))?;
    let versions = app.server.store.versions(&project.id).await?;
    let href = |video: &str| Some(video_href(&project, branch, video));
    let base = base_of(&app.server, &project, &versions, &head).await?;
    let site = app.server.site_of(&project.id, head.as_str()).await?;
    let link = |video: &str| Some(app.server.revision_link(&project, branch, number, video));
    let changes = app.server.changes(&project, &base, site.as_ref(), link, href).await?;
    let changes = changes.ok_or_else(|| missing(NO_CHANGES))?;
    let changes = view.shown_changes(changes);
    let video = changes.videos.iter().find(|video| video.id == path.video).cloned();
    let video = video.ok_or_else(|| missing(format!("this draft has no video {}", path.video)))?;
    Ok(VideoDiffProps {
        head: page_head(&[&format!("Changes of {}", video.title), &project.name]),
        bar: view.bar_in_level(&project, level_of(&project, branch, &name)),
        video,
        from: DiffFrom { kind: DiffFromKind::Draft, name, href: draft_href(&project, branch) },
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
    commits_page(&view, &path, None).await
}

/// The page at `cursor` of the commits of a branch.
pub async fn commits_page(
    view: &View,
    path: &BranchPath,
    cursor: Option<&str>,
) -> Result<CommitsProps, Reply> {
    let server = &view.server;
    let project = view.project(&path.address).await?;
    let name = match path.branch.as_str() {
        "main" => server.latest(&project.id).await?.map(|_| "main".to_owned()),
        branch => server.store.draft(&project.id, branch).await?.map(|draft| draft.name),
    };
    let name = name.ok_or_else(|| missing("no draft at this link"))?;
    let repository = project.id.repository().clone();
    let log = Log { repository, at: path.branch.clone() };
    let log = server.git.call(log).await?;
    let page = page(cursor, ROWS_OF_PAGE, log.len(), |range| log[range].to_vec());
    let page = page.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let versions = server.store.versions(&project.id).await?;
    let (commits, _) = with_builds(server, &project, &versions, &page.items).await?;
    let title = match path.branch.as_str() {
        "main" => "Published versions".to_owned(),
        _ => format!("Commits of {name}"),
    };
    Ok(CommitsProps {
        bar: view.bar_in_level(&project, level_of(&project, &path.branch, &name)),
        head: page_head(&[&title, &project.name]),
        name,
        org: project.org.to_string(),
        address: project.address.to_string(),
        project_name: project.name,
        branch: path.branch.clone(),
        commits: page.map(|_| commits),
    })
}

/// The rows of `commits`, and the runs of their builds, newest first.
async fn with_builds(
    server: &Server,
    project: &Project,
    versions: &[VersionRow],
    commits: &[Commit],
) -> Result<(Vec<CommitRow>, Vec<RunRow>), Failure> {
    let (mut rows, mut tasks) = (Vec::new(), Vec::new());
    for commit in commits {
        let builds = server.store.builds_of(&project.id, commit.id.as_str()).await?;
        let row = row_of(commit, versions, Server::check(&builds));
        tasks.extend(newest(&builds).map(|build| build.task));
        rows.push(row);
    }
    let runs = server.runs_of(&tasks).await?;
    Ok((rows, rows_of(project, &runs)))
}

/// The commits that a version squashed or squashes, for the tabs of code mode.
#[derive(Default)]
pub struct SquashedCommits {
    /// The newest ones, newest first.
    pub commits: Vec<CommitRow>,
    /// The runs of the builds of `commits`, newest first.
    pub runs: Vec<RunRow>,
    /// The number of all of them.
    pub count: usize,
}

impl View {
    /// A row of the tab Revisions.
    async fn revision(
        &self,
        project: &Project,
        branch: &str,
        (revision, builds): &(records::Revision, Vec<Build>),
    ) -> Result<Revision, Failure> {
        let server = &self.server;
        let commit = revision.commit.as_str();
        let passed = server.passed(current(builds)).await?;
        let first = passed.as_ref().and_then(|passed| passed.site.videos.first());
        Ok(Revision {
            number: revision.number,
            subject: revision.subject.clone(),
            author: revision.pushed_by.clone().unwrap_or_default(),
            time: iso(revision.pushed_at),
            check: self.check(builds),
            video: first
                .map(|video| server.revision_link(project, branch, revision.number, &video.id)),
            commit: self.member.person.code_mode.then(|| commit.to_owned()),
        })
    }

    /// The commits that `call` gives. None with code mode off: the page does not show them.
    pub async fn squashed(
        &self,
        project: &Project,
        versions: &[VersionRow],
        call: impl Call<Answer = Vec<Squashed>>,
    ) -> Result<SquashedCommits, Failure> {
        if !self.member.person.code_mode {
            return Ok(SquashedCommits::default());
        }
        let git = &self.server.git;
        let squashed = git.call(call).await?;
        let mut commits = Vec::new();
        for squashed in squashed.iter().rev().take(COMMITS) {
            let repository = project.id.repository().clone();
            let commit = squashed.commit.clone();
            commits.extend(git.call(OneCommit { repository, commit }).await?);
        }
        let (commits, runs) = with_builds(&self.server, project, versions, &commits).await?;
        Ok(SquashedCommits { commits, runs, count: squashed.len() })
    }
}

/// The email of the person who made `commit` part of the project: who published it when it is one of `versions`, else who
/// pushed it. The author of a commit is a text that nobody checks: do not show it.
fn person_of<'a>(commit: &'a Commit, versions: &'a [VersionRow]) -> &'a str {
    let version = versions.iter().find(|version| version.commit == commit.id);
    version.map_or(&commit.committer.email, |version| &version.published_by)
}

fn row_of(commit: &Commit, versions: &[VersionRow], check: Option<Check>) -> CommitRow {
    let (subject, body) = commit.subject_and_body();
    CommitRow {
        hash: commit.id.to_string(),
        subject,
        body,
        author: person_of(commit, versions).to_owned(),
        time: iso_time(commit.author.time),
        check,
    }
}

pub async fn commit(
    app: WebApp,
    view: View,
    request: Request,
    path: CommitPath,
    (): (),
) -> Result<CommitProps, Reply> {
    let server = &app.server;
    let project = view.project(&path.address).await?;
    let id = CommitId::parse(&path.commit).ok_or_else(|| missing("not found"))?;
    let repository = project.id.repository().clone();
    let commit = server.git.call(OneCommit { repository, commit: id.clone() }).await?;
    let commit = commit.ok_or_else(|| missing("no commit at this link"))?;
    let builds = server.store.builds_of(&project.id, id.as_str()).await?;
    let passed = server.passed(current(&builds)).await?;
    let build = match newest(&builds) {
        Some(build) => Some(CommitBuild {
            id: build.task.key(),
            runs: rows_of(&project, &server.runs_of(&[build.task]).await?),
            retryable: server.retryable(&project, build.run).await?,
            new_sentences: build.new_sentences,
            new_characters: build.new_characters,
        }),
        None => None,
    };
    let branch = match newest(&builds) {
        Some(build) => build.branch.clone(),
        None => server
            .git
            .call(BranchOf { repository: project.id.repository().clone(), commit: id.clone() })
            .await?
            .ok_or_else(|| missing("no commit at this link"))?,
    };
    let draft = server.store.draft(&project.id, &branch).await?;
    let name = draft.as_ref().map_or(&branch, |draft| &draft.name).clone();
    let versions = server.store.versions(&project.id).await?;
    let is_head = match &draft {
        Some(draft) => draft.newest.commit == id,
        None => versions.first().is_some_and(|version| version.commit == id),
    };
    // The newest commit of the draft, when it is another one.
    let newest = draft
        .filter(|_| !is_head)
        .map(|DraftRow { newest, .. }| Squashed { commit: newest.commit, subject: newest.subject });
    let base = base_of(server, &project, &versions, &id).await?;
    let site = passed.as_ref().map(|passed| &passed.site);
    // A commit that is no revision and no version has no page of its videos.
    let version = versions.iter().find(|version| version.commit == id);
    let revision = server.store.revision_at(&project.id, id.as_str()).await?;
    let link = |video: &str| match (version, &revision) {
        (Some(version), _) => Some(server.version_link(&project, version.number, video)),
        (None, Some((branch, number))) => {
            Some(server.revision_link(&project, branch, *number, video))
        }
        (None, None) => None,
    };
    let changes = server.changes(&project, &base, site, link, |_| None).await?;
    // The first parent of version 1 is a commit of its draft.
    let parent = match (version, &base) {
        (None, _) => commit.parents.first().cloned(),
        (Some(_), Base::Version { commit, .. }) => CommitId::parse(commit),
        (Some(_), _) => None,
    };
    let code_changes = view.code_changes(&request, &project, parent.clone(), &id).await?;
    let video = passed.as_ref().and_then(|passed| link(&passed.site.videos[0].id));
    let row = row_of(&commit, &versions, Server::check(&builds));
    Ok(CommitProps {
        bar: view.bar_in_level(&project, level_of(&project, &branch, &name)),
        head: page_head(&[&row.subject, &project.name]),
        name,
        newest,
        branch,
        commit: CommitDetail {
            commit: row,
            parent: parent.as_ref().map(ToString::to_string),
            video,
            build,
        },
        changes,
        base,
        code_changes,
        info: passed.as_ref().map(|passed| info(&passed.site)),
        org: project.org.to_string(),
        address: project.address.to_string(),
    })
}
