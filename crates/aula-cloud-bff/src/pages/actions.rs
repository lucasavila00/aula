//! The actions of the web app: `aula-cloud-contract` says what each does. An action
//! answers with the page to show next.
//!
//! Publish and Close can be refused because the page is old: the page of the draft then says why.

use aula_cloud_contract::{
    ArchiveProject, BranchPath, CloseDraft, CloseIssue, CreateProject, ListQuery, NameErrors,
    PEOPLE, PROJECT, ProjectPath, PublishDraft, RenameDraft, RenameProject, Retry, Right,
    RunAction, SetCodeMode, SetLevel, SetVisibility, StartThread, TextErrors, ThreadChange,
    WriteIssue, WriteMessage, is_page,
};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::activity::Actor;
use aula_cloud_store::projects::{Address, Owner, Project, ProjectId};
use aula_cloud_store::tasks::TaskKind;
use aula_inertia::{Reply, Request, failure, page_again, page_here, redirect};
use axum::http::{HeaderMap, StatusCode};

use super::WebApp;
use super::changes::version_at;
use super::drafts::{draft_href, draft_page};
use super::view::{View, drafts_href, home, missing};
use crate::answer::Failure;
use crate::issues::{NewIssue, WrittenText};
use crate::levels::Allowed;
use crate::limits::no_build;
use crate::records::clean_name;
use crate::runs::{ReadRun, run_href};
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
    request: Request,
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
    Ok(redirect(draft_here(&request, &project, branch)))
}

/// Publishes a draft at its head: a new version, with the name of the draft.
pub async fn publish(
    app: WebApp,
    view: View,
    request: Request,
    body: PublishDraft,
) -> Result<Reply, Reply> {
    let PublishDraft { address, branch, commit } = body;
    let project = view.unarchived(&address).await?;
    is_draft(&branch)?;
    let commit =
        CommitId::parse(&commit).ok_or_else(|| bad("Publish needs the whole commit id"))?;
    match app.server.git.publish(&project.id, &branch, commit, &view.member.person).await? {
        Ok(()) => Ok(redirect(draft_here(&request, &project, &branch))),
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

/// Gives a person a level. An admin who takes their own level away goes to the home page: they no longer see the people.
pub async fn set_level(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: SetLevel,
) -> Result<Reply, Reply> {
    let SetLevel { person, level, q } = body;
    let cursor = app.server.set_level(&allowed, &person, level, &words_of(q.as_deref())).await?;
    // An admin can change their own level: this reads it again.
    let member = app.server.member(&view.member.org, &view.member.person).await?;
    let member = member.ok_or_else(|| missing("not found"))?;
    if !member.has(Right::ChangeLevels) {
        return Ok(redirect(home(&member.org.address)));
    }
    Ok(redirect(PEOPLE.href(&view.org(), &ListQuery { q, cursor })))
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
    let (task, person) = (&found.run.task, &view.member.person);
    if let TaskKind::Build(_) = task.kind
        && let Some(why) = no_build(server, person).await?
    {
        return Ok(text_refused(back.unwrap_or_else(|| run_href(&project, found.run.id)), why));
    }
    let next = server.store.retry(&project, task, Actor::web(&person.id)).await;
    match next.map_err(Failure::from)? {
        Ok(next) => Ok(redirect(back.unwrap_or_else(|| run_href(&project, next)))),
        // Another person was faster, or the page is old.
        Err(_) => Err(failure(StatusCode::CONFLICT, NO_RETRY)),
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

/// The link of the page of a draft. On this page, it is the URL that the person has: its tab stays open.
fn draft_here(request: &Request, project: &Project, branch: &str) -> String {
    let draft = draft_href(project, branch);
    let here = request.sender().filter(|page| page.split('?').next() == Some(&draft));
    here.unwrap_or(draft)
}

/// The page of a draft, with which action is refused and why.
async fn refused(
    view: &View,
    request: &Request,
    project: &Project,
    branch: String,
    why: String,
) -> Result<Reply, Reply> {
    let here = draft_here(request, project, &branch);
    let url = view.server.settings.app_url.root.join(&here).map_err(Failure::from)?;
    let path =
        BranchPath { org: project.org.to_string(), address: project.address.to_string(), branch };
    let page = draft_page(view, request, &path, Some(why)).await?;
    Ok(page_here(&Request { url, ..request.clone() }, &page, HeaderMap::new()))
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
