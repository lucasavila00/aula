//! The actions of the web app: `aula-cloud-contract` says what each does. An action
//! answers with the page to show next.
//!
//! Publish and Close can be refused because the page is old: the page of the draft then says why.

use aula_cloud_contract::{
    ArchiveProject, BranchPath, CloseDraft, CloseIssue, CreateProject, IssueView, NameErrors,
    PROJECT, ProjectPath, PublishDraft, REVISION_VIDEO, RenameDraft, RenameProject, Retry, Right,
    RunAction, SetCodeMode, SetLevel, SetVisibility, ShowActivity, ShowCommits, ShowNarrationUrls,
    ShowPeople, ShowProjects, ShowRuns, ShowVideoIssues, ShowWarnings, StartThread, TextErrors,
    ThreadChange, VERSION_VIDEO, VideoQuery, WATCH, WriteIssue, WriteMessage, is_page,
};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::activity::Actor;
use aula_cloud_store::projects::{Address, Owner, Project, ProjectId};
use aula_cloud_store::runs::{OverLimit, RunId};
use aula_cloud_store::tasks::NoRetry;
use aula_inertia::{Reply, Request, failure, page_again, page_at, page_here, redirect};
use axum::http::{HeaderMap, StatusCode};

use super::activity::activity_page;
use super::changes::version_at;
use super::drafts::{commits_page, draft_href, draft_page};
use super::listed::home_page;
use super::narration_urls::narration_urls_page;
use super::people::people_page;
use super::runs::{project_runs_page, run_page, runs_page};
use super::video::{VideoAt, VideoLink, no_video, video_page};
use super::view::{View, drafts_href, home, missing, path_of};
use super::{Visitor, WebApp, closed_home};
use crate::answer::Failure;
use crate::issues::{ClosedPage, NewIssue, WrittenText};
use crate::levels::Allowed;
use crate::records::clean_name;
use crate::runs::{ReadRun, run_href, run_path};
use crate::search::words_of;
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

/// What a person reads when a retry has no use.
const NO_RETRY: &str = "there is nothing to retry: load the page again to see what is ready";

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

/// The page of a video, with its open issues or with a page of its closed ones.
pub async fn show_video_issues(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowVideoIssues,
) -> Result<Reply, Reply> {
    let ShowVideoIssues { link, view: chosen, query, cursor } = body;
    let shown = (chosen == IssueView::Closed).then_some(ClosedPage { cursor: cursor.as_deref() });
    let query = VideoQuery { at: None, q: query.q };
    let of = VideoLink::read(&link).filter(|link| link.org() == view.org().org);
    let of = of.ok_or_else(|| no_video(None))?;
    let asked = VideoAt::read(&view.server, &of, &view.member.reader()).await?;
    let page = video_page(&view, &asked.map_err(no_video)?, &query, shown).await?;
    Ok(match &of {
        VideoLink::Published(path) => page_at(&WATCH, path, &query, &page),
        VideoLink::Revision(path) => page_at(&REVISION_VIDEO, path, &query, &page),
        VideoLink::Version(path) => page_at(&VERSION_VIDEO, path, &query, &page),
    })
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

/// The page of a run, with another page of its warnings.
pub async fn show_warnings(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowWarnings,
) -> Result<Reply, Reply> {
    let ShowWarnings { address, run, group, cursor } = body;
    let path = run_path(&view.project(&address).await?, RunId::of(run));
    let page = run_page(&view, &path, group, cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::RUN, &path, &(), &page))
}

/// The list of the runs, with another page of it.
pub async fn show_runs(_: WebApp, view: View, _: Request, body: ShowRuns) -> Result<Reply, Reply> {
    let ShowRuns { address, query, cursor } = body;
    let cursor = cursor.as_deref();
    let Some(address) = address else {
        let page = runs_page(&view, &query, cursor).await?;
        return Ok(page_at(&aula_cloud_contract::RUNS, &view.org(), &query, &page));
    };
    let path = path_of(&view.project(&address).await?);
    let page = project_runs_page(&view, &path, &query, cursor).await?;
    Ok(page_at(&aula_cloud_contract::PROJECT_RUNS, &path, &query, &page))
}

/// The page of the activity, with another page of its actions, or with those of the other choice.
pub async fn show_activity(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowActivity,
) -> Result<Reply, Reply> {
    let ShowActivity { view: shown, query, cursor } = body;
    let page = activity_page(&view, shown, &query, cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::ACTIVITY, &view.org(), &query, &page))
}

/// The page of the people, with another page of its list.
pub async fn show_people(
    _: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: ShowPeople,
) -> Result<Reply, Reply> {
    let ShowPeople { query, cursor } = body;
    let page = people_page(&view, &allowed, &query, cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::PEOPLE, &view.org(), &query, &page))
}

/// The page of the narration URLs, with another page of its list.
pub async fn show_narration_urls(
    _: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: ShowNarrationUrls,
) -> Result<Reply, Reply> {
    let ShowNarrationUrls { query, cursor } = body;
    let page = narration_urls_page(&view, &allowed, &query, cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::NARRATION_URLS, &view.org(), &query, &page))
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

/// Gives a person a level. An admin who takes their own level away goes to the home page: they no longer see the people.
pub async fn set_level(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: SetLevel,
) -> Result<Reply, Reply> {
    let SetLevel { person, level, query } = body;
    let words = words_of(query.q.as_deref());
    let cursor = app.server.set_level(&allowed, &person, level, &words).await?;
    // An admin can change their own level: this reads it again.
    let member = app.server.member(&view.member.org, &view.member.person).await?;
    let view = View { member: member.ok_or_else(|| missing("not found"))?, ..view };
    let Ok(allowed) = view.member.allow(Right::ChangeLevels) else {
        return Ok(redirect(home(&view.member.org.address)));
    };
    let page = people_page(&view, &allowed, &query, cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::PEOPLE, &view.org(), &query, &page))
}

/// The run with the number `number`, when the person can read its project.
async fn run_of(view: &View, number: i64) -> Result<ReadRun, Reply> {
    view.server.run(number, &[view.member.reader()]).await?.map_err(missing)
}

/// Stops a run, also of an archived project: it has a place in the queue.
pub async fn stop(app: WebApp, view: View, _: Request, body: RunAction) -> Result<Reply, Reply> {
    let back = page_of(&app, &body.back)?;
    let ReadRun { run, .. } = run_of(&view, body.run).await?;
    app.server.store.stop(&run, Actor::web(&view.member.person.id)).await.map_err(Failure::from)?;
    Ok(redirect(back))
}

/// Puts a run that waits at the top of the queue, also of an archived project.
pub async fn move_to_top(
    app: WebApp,
    view: View,
    _: Request,
    body: RunAction,
) -> Result<Reply, Reply> {
    let back = page_of(&app, &body.back)?;
    let ReadRun { run, .. } = run_of(&view, body.run).await?;
    app.server
        .store
        .move_to_top(&run, Actor::web(&view.member.person.id))
        .await
        .map_err(Failure::from)?;
    Ok(redirect(back))
}

/// Starts a new run of the build or the download of a run, and shows its page or the page `back`.
pub async fn retry(app: WebApp, view: View, _: Request, body: Retry) -> Result<Reply, Reply> {
    let server = &app.server;
    let back = body.back.map(|back| page_of(&app, &back)).transpose()?;
    let found = run_of(&view, body.run).await?;
    let project = found.unarchived().map_err(|why| failure(StatusCode::FORBIDDEN, why))?;
    let by = Actor::web(&view.member.person.id);
    let most = server.settings.limits.builds_per_person_per_hour;
    let next = server.store.retry(&project, &found.run.task, by, most).await;
    match next.map_err(Failure::from)? {
        Ok(next) => Ok(redirect(back.unwrap_or_else(|| run_href(&project, next)))),
        // Another person was faster, or the page is old.
        Err(NoRetry::NoUse(_)) => Err(failure(StatusCode::CONFLICT, NO_RETRY)),
        Err(NoRetry::OverLimit(OverLimit { after, .. })) => {
            let text = format!("Too many changes in one hour. Retry after {after} UTC.");
            let back = back.unwrap_or_else(|| run_href(&project, found.run.id));
            Ok(text_refused(back, text))
        }
    }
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

pub async fn code_mode(
    app: WebApp,
    view: View,
    _: Request,
    body: SetCodeMode,
) -> Result<Reply, Reply> {
    app.server.set_code_mode(&view.member.person.id, body.code_mode).await?;
    Ok(redirect(page_of(&app, &body.back)?))
}
