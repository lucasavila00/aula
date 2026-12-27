//! The actions of the web app: `aula-cloud-contract` says what each does. An action
//! answers with the page to show next.
//!
//! Publish and Close can be refused because the page is old: the page of the draft then says why.

use aula_cloud_contract::{
    ArchiveProject, BranchPath, BuildAction, BuildPath, COMMIT_VIDEO, CloseDraft, CloseIssue,
    CreateProject, NameErrors, PROJECT, ProjectPath, PublishDraft, RenameDraft, RenameProject,
    RestartBuild, RetryBuild, SetCodeMode, SetLevel, SetShowArchived, SetVisibility, ShowActivity,
    ShowBuilds, ShowClosedIssues, ShowCommits, ShowNarrationUrls, ShowPeople, ShowProjects,
    ShowWarnings, StartThread, TextErrors, ThreadChange, VideoQuery, WATCH, WriteIssue,
    WriteMessage, is_page,
};
use aula_cloud_s2s_contract::{CommitId, NoBuild};
use aula_cloud_store::activity::Actor;
use aula_cloud_store::jobs::JobId;
use aula_cloud_store::projects::{Address, Owner, Project, ProjectId};
use aula_inertia::{Reply, Request, failure, page_again, page_at, page_here, redirect};
use axum::http::{HeaderMap, StatusCode};

use super::activity::activity_page;
use super::builds::{at, build_page, builds_page, project_builds_page};
use super::changes::version_at;
use super::drafts::{commits_page, draft_href, draft_page};
use super::listed::home_page;
use super::narration_urls::narration_urls_page;
use super::people::people_page;
use super::video::{VideoAt, VideoLink, no_video, video_page};
use super::view::{View, drafts_href, home, missing, path_of};
use super::{Visitor, WebApp, closed_home};
use crate::answer::Failure;
use crate::builds;
use crate::issues::{ClosedPage, NewIssue, WrittenText};
use crate::levels::Allowed;
use crate::records::clean_name;
use crate::server::Server;
use crate::threads::{NO_MESSAGE, Write};

fn bad(message: &str) -> Reply {
    failure(StatusCode::BAD_REQUEST, message)
}

/// The errors of the name `name`, and of `address` for the project `of` (`None` for a new one).
async fn project_errors(
    View { server, member }: &View,
    name: &str,
    address: &Result<Address, String>,
    of: Option<&ProjectId>,
) -> Result<NameErrors, Failure> {
    let address = match address {
        Err(refused) => Some(refused.clone()),
        Ok(address) => match server.store.owner(&member.org.id, address.as_str()).await? {
            None => None,
            Some(Owner::Archived(_)) => {
                Some("An archived project has this address. Change it.".to_owned())
            }
            Some(Owner::Open(owner)) if Some(&owner.id) == of => None,
            Some(Owner::Open(_)) => Some("Another project has this address. Change it.".to_owned()),
        },
    };
    Ok(NameErrors { name: name.is_empty().then_some("Type a name."), address })
}

/// The page `back` again, with why the server refused the text.
fn text_refused(back: String, text: String) -> Reply {
    page_again(back, &TextErrors { text })
}

/// The path and the query of the page `back` of the app.
pub fn page_of(app: &WebApp, back: &str) -> Result<String, Reply> {
    let root = &app.server.settings.app_url.root;
    let page = root.join(back).ok().filter(|page| page.origin() == root.origin());
    // A path of no page can be `//other.test/`, which a browser reads as another site.
    let page = page.filter(|page| is_page(page.path()));
    let page = page.ok_or_else(|| bad("back is a path of the web app"))?;
    let query = page.query().map(|query| format!("?{query}")).unwrap_or_default();
    Ok(format!("{}{query}", page.path()))
}

/// `main` has the published versions, and it is no draft.
fn is_draft(branch: &str) -> Result<(), Reply> {
    if branch == "main" {
        return Err(bad("main is not a draft: publish a draft"));
    }
    Ok(())
}

/// Makes a project. The home page shows why it cannot.
pub async fn create(
    app: WebApp,
    view: View,
    _: Request,
    body: CreateProject,
) -> Result<Reply, Reply> {
    let (name, address) = (clean_name(&body.name), Address::parse(&body.address));
    if let (false, Ok(address)) = (name.is_empty(), &address)
        && app
            .server
            .create_project(&view.member.org.id, address, &name, Actor::web(&view.member.person.id))
            .await?
    {
        let path = ProjectPath { org: view.org().org, address: address.to_string() };
        return Ok(redirect(PROJECT.href(&path, &())));
    }
    let errors = project_errors(&view, &name, &address, None).await?;
    Ok(page_again(home(&view.member.org.address), &errors))
}

/// Gives a project its name and its main address. The page `back` shows why it cannot.
pub async fn rename(
    app: WebApp,
    view: View,
    _: Request,
    body: RenameProject,
) -> Result<Reply, Reply> {
    let project = view.unarchived(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let (name, address) = (clean_name(&body.name), Address::parse(&body.new_address));
    if let (false, Ok(address)) = (name.is_empty(), &address)
        && app.server.rename_project(&project, &name, address, &view.member.person.id).await?
    {
        // A page of the project moves to its main address.
        return Ok(redirect(back));
    }
    let of = Some(&project.id);
    let errors = project_errors(&view, &name, &address, of).await?;
    Ok(page_again(back, &errors))
}

/// Hides a project. Its git repository and its builds stay.
pub async fn archive(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: ArchiveProject,
) -> Result<Reply, Reply> {
    let project = view.unarchived(&body.address).await?;
    app.server.archive(&project, &allowed).await?;
    Ok(redirect(home(&view.member.org.address)))
}

/// Sets who can watch the published videos of a project. The page `back` shows the new value.
pub async fn set_visibility(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: SetVisibility,
) -> Result<Reply, Reply> {
    let project = view.unarchived(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    app.server.set_visibility(&project, body.visibility, &allowed).await?;
    Ok(redirect(back))
}

pub async fn rename_draft(
    app: WebApp,
    view: View,
    _: Request,
    body: RenameDraft,
) -> Result<Reply, Reply> {
    let RenameDraft { address, branch, name } = &body;
    let project = view.unarchived(address).await?;
    is_draft(branch)?;
    let name = clean_name(name);
    if name.is_empty() {
        return Err(bad("a draft needs a name"));
    }
    if !app.server.rename_draft(&project, branch, &name, &view.member.person.id).await? {
        return Err(missing("the project has no such draft"));
    }
    Ok(redirect(draft_href(&project, branch)))
}

/// Publishes a draft at its head: a new version, with the name of the draft.
pub async fn publish(
    app: WebApp,
    view: View,
    request: Request,
    body: PublishDraft,
) -> Result<Reply, Reply> {
    let PublishDraft { address, branch, commit, base } = body;
    let project = view.unarchived(&address).await?;
    is_draft(&branch)?;
    let commit =
        CommitId::parse(&commit).ok_or_else(|| bad("Publish needs the whole commit id"))?;
    let base = base.map(|base| {
        CommitId::parse(&base).ok_or_else(|| bad("Publish needs the whole commit id of the base"))
    });
    let base = base.transpose()?;
    match app.server.git.publish(&project.id, &branch, commit, base, &view.member.person).await? {
        Ok(()) => Ok(redirect(draft_href(&project, &branch))),
        Err(why) => {
            refused(&view, &request, &project, branch, format!("Publish refused: {why}")).await
        }
    }
}

/// Writes an issue on a paragraph of a version. The page `back` shows why the text is refused.
pub async fn write_issue(
    app: WebApp,
    view: View,
    _: Request,
    body: WriteIssue,
) -> Result<Reply, Reply> {
    let WriteIssue { address, commit, video, chapter, number, text, back } = body;
    let project = view.unarchived(&address).await?;
    let back = page_of(&app, &back)?;
    let text = match WrittenText::parse(&text, "Write what must change.") {
        Ok(text) => text,
        Err(why) => return Ok(text_refused(back, why.to_owned())),
    };
    let versions = app.server.store.versions(&project.id).await?;
    let commit = CommitId::parse(&commit).filter(|commit| version_at(&versions, commit).is_some());
    let commit = commit.ok_or_else(|| bad("an issue is on a published version"))?;
    let by = Actor::web(&view.member.person.id);
    let issue = NewIssue { commit: &commit, chapter: &chapter, number, text: &text, by };
    let site = app.server.site_of(&project.id, commit.as_str()).await?;
    let written = match site.as_ref().and_then(|site| site.video(&video)) {
        Some(video) => {
            let said = app.server.said(video).await?;
            app.server.write_issue(&project, &said, issue).await?
        }
        None => None,
    };
    match written {
        Some(_) => Ok(redirect(back)),
        None => Err(missing("the version has no such paragraph")),
    }
}

/// Closes an issue, with why. The page `back` shows why the text is refused.
pub async fn close_issue(
    app: WebApp,
    view: View,
    _: Request,
    body: CloseIssue,
) -> Result<Reply, Reply> {
    let project = view.unarchived(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let text = match WrittenText::parse(&body.text, "Write why you close the issue.") {
        Ok(text) => text,
        Err(why) => return Ok(text_refused(back, why.to_owned())),
    };
    app.server.close_issue(&project, &body.issue, &text, &view.member.person.id).await?;
    Ok(redirect(back))
}

/// Starts a thread of a draft.
pub async fn start_thread(
    app: WebApp,
    view: View,
    _: Request,
    body: StartThread,
) -> Result<Reply, Reply> {
    let StartThread { address, branch, text, back } = body;
    write_in_thread(&app, &view, &address, &branch, Write::Start, &text, &back).await
}

/// Writes in a thread of a draft: an answer, or why it closes or opens again.
pub async fn write_message(
    app: WebApp,
    view: View,
    _: Request,
    body: WriteMessage,
) -> Result<Reply, Reply> {
    let WriteMessage { address, branch, thread, text, does, back } = body;
    let write = match does {
        None => Write::Answer(&thread),
        Some(ThreadChange::Close) => Write::Close(&thread),
        Some(ThreadChange::Open) => Write::Reopen(&thread),
    };
    write_in_thread(&app, &view, &address, &branch, write, &text, &back).await
}

/// Writes a message on a draft. The dialog on the page `back` shows why it cannot.
async fn write_in_thread(
    app: &WebApp,
    view: &View,
    address: &str,
    branch: &str,
    write: Write<'_>,
    text: &str,
    back: &str,
) -> Result<Reply, Reply> {
    let project = view.unarchived(address).await?;
    is_draft(branch)?;
    let back = page_of(app, back)?;
    let text = match WrittenText::parse(text, NO_MESSAGE) {
        Ok(text) => text,
        Err(why) => return Ok(text_refused(back, why.to_owned())),
    };
    let by = Actor::web(&view.member.person.id);
    match app.server.write_message(&project, branch, write, &text, by).await? {
        Ok(_) => Ok(redirect(back)),
        Err(why) => Ok(text_refused(back, why)),
    }
}

/// The page of a video, with a page of its closed issues.
pub async fn show_closed_issues(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowClosedIssues,
) -> Result<Reply, Reply> {
    let ShowClosedIssues { link, cursor } = body;
    let shown = Some(ClosedPage { cursor: cursor.as_deref() });
    let query = VideoQuery { at: None };
    let of = VideoLink::read(&link).filter(|link| link.org() == view.org().org);
    let of = of.ok_or_else(no_video)?;
    let asked = VideoAt::read(&view.server, of, &view.member.in_web_app()).await?;
    let page = video_page(&view, &asked.ok_or_else(no_video)?, &query, shown).await?;
    if let Some(path) = WATCH.read(&link) {
        return Ok(page_at(&WATCH, &path, &query, &page));
    }
    let path = COMMIT_VIDEO.read(&link).ok_or_else(no_video)?;
    Ok(page_at(&COMMIT_VIDEO, &path, &query, &page))
}

/// The page of the commits of a branch, with another page of its list.
pub async fn show_commits(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowCommits,
) -> Result<Reply, Reply> {
    let ShowCommits { address, branch, cursor } = body;
    let project = view.project(&address).await?;
    let path =
        BranchPath { org: project.org.to_string(), address: project.address.to_string(), branch };
    let page = commits_page(&view, &path, cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::COMMITS, &path, &(), &page))
}

/// The page of a build, with another page of its warnings.
pub async fn show_warnings(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowWarnings,
) -> Result<Reply, Reply> {
    let ShowWarnings { address, commit, n, group, cursor } = body;
    let ProjectPath { org, address } = path_of(&view.project(&address).await?);
    let path = BuildPath { org, address, commit, n };
    let page = build_page(&view, &path, group, cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::BUILD, &path, &(), &page))
}

/// The list of the builds, with another page of it.
pub async fn show_builds(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowBuilds,
) -> Result<Reply, Reply> {
    let cursor = body.cursor.as_deref();
    let Some(address) = body.address else {
        let page = builds_page(&view, cursor).await?;
        return Ok(page_at(&aula_cloud_contract::BUILDS, &view.org(), &(), &page));
    };
    let path = path_of(&view.project(&address).await?);
    let page = project_builds_page(&view, &path, cursor).await?;
    Ok(page_at(&aula_cloud_contract::PROJECT_BUILDS, &path, &(), &page))
}

/// The page of the activity, with another page of its actions.
pub async fn show_activity(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowActivity,
) -> Result<Reply, Reply> {
    let page = activity_page(&view, body.cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::ACTIVITY, &view.org(), &(), &page))
}

/// The page of the people, with another page of its list.
pub async fn show_people(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowPeople,
) -> Result<Reply, Reply> {
    let page = people_page(&view, body.cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::PEOPLE, &view.org(), &(), &page))
}

/// The page of the narration URLs, with another page of its list.
pub async fn show_narration_urls(
    _: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: ShowNarrationUrls,
) -> Result<Reply, Reply> {
    let page = narration_urls_page(&view, &allowed, body.cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::NARRATION_URLS, &view.org(), &(), &page))
}

/// The home page of a person with no sign-in, with another page of the listed projects. With no such project, a
/// signed-in person goes to the home page.
pub async fn show_projects(
    app: WebApp,
    visitor: Visitor,
    request: Request,
    body: ShowProjects,
) -> Result<Reply, Reply> {
    let stranger = match visitor {
        Visitor::Person(view) => return Ok(redirect(home(&view.member.org.address))),
        Visitor::Stranger(stranger, ()) => stranger,
    };
    let listed = app.server.listed_projects(&stranger.org.id).await?;
    if listed.is_empty() {
        return Ok(closed_home(stranger.person.as_ref(), &request));
    }
    let home = home(&stranger.org.address);
    let page = home_page(&app.server, &stranger, listed, body.cursor.as_deref()).await?;
    let url = app.server.settings.app_url.root.join(&home).map_err(Failure::from)?;
    let home = Request { url, ..request };
    Ok(page_here(&home, &page, HeaderMap::new()))
}

/// Gives a person a level.
pub async fn set_level(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: SetLevel,
) -> Result<Reply, Reply> {
    let cursor = app.server.set_level(&allowed, &body.person, body.level).await?;
    // An admin can change their own level: this reads it again.
    let member = app.server.member(&view.member.org, &view.member.person).await?;
    let view = View { member: member.ok_or_else(|| missing("not found"))?, ..view };
    let page = people_page(&view, Some(&cursor)).await?;
    Ok(page_at(&aula_cloud_contract::PEOPLE, &view.org(), &(), &page))
}

/// Builds a commit again, or makes the first build of a commit that has none.
pub async fn retry(app: WebApp, view: View, _: Request, body: RetryBuild) -> Result<Reply, Reply> {
    let RetryBuild { address, commit, back } = body;
    let server = &app.server;
    let project = view.unarchived(&address).await?;
    let back = back.map(|back| page_of(&app, &back)).transpose()?;
    let next = builds::retry(server, &project, &commit, Actor::web(&view.member.person.id)).await?;
    let next = next.map_err(|refused| {
        let message = match refused {
            // The page offers Retry only when it is possible: this page is old.
            NoBuild::Old(_) => "this build cannot run again now: load its page again".to_owned(),
            NoBuild::Draft(why) => why,
        };
        failure(StatusCode::CONFLICT, message)
    })?;
    started(server, &project, commit, &next, back).await
}

/// The page `back`, or the page of the new build `next`. The build runs now: each page loads again until it ends.
async fn started(
    server: &Server,
    project: &Project,
    commit: String,
    next: &JobId,
    back: Option<String>,
) -> Result<Reply, Reply> {
    if let Some(back) = back {
        return Ok(redirect(back));
    }
    let build = server.store.build(next).await?.ok_or_else(|| missing("not found"))?;
    let path = BuildPath {
        org: project.org.to_string(),
        address: project.address.to_string(),
        commit,
        n: build.n,
    };
    Ok(redirect(aula_cloud_contract::BUILD.href(&path, &())))
}

/// Stops a build, also of an archived project: it has a place in the queue.
pub async fn stop(app: WebApp, view: View, _: Request, body: BuildAction) -> Result<Reply, Reply> {
    let BuildAction { address, commit, n, back } = body;
    let back = page_of(&app, &back)?;
    let (_, build) = at(&view, &BuildPath { org: view.org().org, address, commit, n }).await?;
    builds::stop(&app.server, &build, Actor::web(&view.member.person.id)).await?;
    Ok(redirect(back))
}

/// Puts a build that waits at the top of the queue, also of an archived project.
pub async fn move_to_top(
    app: WebApp,
    view: View,
    _: Request,
    body: BuildAction,
) -> Result<Reply, Reply> {
    let BuildAction { address, commit, n, back } = body;
    let back = page_of(&app, &back)?;
    let (_, build) = at(&view, &BuildPath { org: view.org().org, address, commit, n }).await?;
    builds::move_to_top(&app.server, &build, Actor::web(&view.member.person.id)).await?;
    Ok(redirect(back))
}

/// Stops a build, and starts the next one of its commit.
pub async fn restart(
    app: WebApp,
    view: View,
    _: Request,
    body: RestartBuild,
) -> Result<Reply, Reply> {
    let RestartBuild { address, commit, n, back } = body;
    let project = view.unarchived(&address).await?;
    let back = back.map(|back| page_of(&app, &back)).transpose()?;
    let (_, build) =
        at(&view, &BuildPath { org: view.org().org, address, commit: commit.clone(), n }).await?;
    let by = Actor::web(&view.member.person.id);
    let next = builds::restart(&app.server, &project, &build, by).await?;
    let next = next.map_err(|why| failure(StatusCode::CONFLICT, why))?;
    started(&app.server, &project, commit, &next, back).await
}

/// Closes a draft at its head. The page of the draft shows why it cannot.
pub async fn close(
    app: WebApp,
    view: View,
    request: Request,
    body: CloseDraft,
) -> Result<Reply, Reply> {
    let CloseDraft { address, branch, commit } = body;
    let project = view.unarchived(&address).await?;
    is_draft(&branch)?;
    let commit = CommitId::parse(&commit).ok_or_else(|| bad("Close needs the whole commit id"))?;
    match app.server.git.close(&project.id, &branch, commit, &view.member.person).await? {
        Ok(()) => Ok(redirect(drafts_href(&project))),
        Err(why) => {
            refused(&view, &request, &project, branch, format!("Close refused: {why}")).await
        }
    }
}

/// The page of a draft, with which action is refused and why.
async fn refused(
    view: &View,
    request: &Request,
    project: &Project,
    branch: String,
    why: String,
) -> Result<Reply, Reply> {
    let path =
        BranchPath { org: project.org.to_string(), address: project.address.to_string(), branch };
    let page = draft_page(view, request, &path, Some(why)).await?;
    Ok(page_at(&aula_cloud_contract::DRAFT, &path, &(), &page))
}

/// Shows the archived projects to an admin, or hides them.
pub async fn show_archived(
    app: WebApp,
    (_, allowed): (View, Allowed),
    _: Request,
    body: SetShowArchived,
) -> Result<Reply, Reply> {
    app.server.set_show_archived(&allowed, body.show_archived).await?;
    Ok(redirect(page_of(&app, &body.back)?))
}

pub async fn code_mode(
    app: WebApp,
    view: View,
    _: Request,
    body: SetCodeMode,
) -> Result<Reply, Reply> {
    app.server.set_code_mode(&view.member.person.id, body.code_mode).await?;
    Ok(redirect(page_of(&app, &body.back)?))
}
