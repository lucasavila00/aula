//! The actions of the web app: `aula-cloud-contract` says what each does. An action
//! answers with the page to show next.
//!
//! Publish and Close can be refused because the page is old: the page of the draft then says why.

use aula_cloud_contract::{
    ArchiveProject, BranchPath, BuildPath, COMMIT_VIDEO, CloseComment, CloseDraft, CodeProps,
    CreateProject, MoveBuildToTop, ProjectErrors, ProjectPath, PublishDraft, RenameDraft,
    RenameProject, RestartBuild, RetryBuild, SetCodeMode, SetLevel, SetShowArchived, SetVisibility,
    ShowActivity, ShowBuilds, ShowClosedComments, ShowCodeCommit, ShowCodeCommits, ShowCommits,
    ShowPeople, ShowProjects, ShowWarnings, StartThread, StopBuild, TextErrors, ThreadChange,
    VideoQuery, WATCH, WriteComment, WriteMessage, is_page,
};
use aula_cloud_s2s_contract::{CommitId, NoBuild};
use aula_cloud_store::activity::Actor;
use aula_cloud_store::projects::{Address, Owner, Project, ProjectId};
use aula_cloud_store::records::BuildId;
use aula_inertia::{Reply, Request, failure, page_again, page_at, page_here, redirect};
use axum::http::{HeaderMap, StatusCode};

use super::activity::activity_page;
use super::builds::{at, build_page, builds_page, project_builds_page};
use super::changes::version_at;
use super::code::{self, Place};
use super::drafts::{commits_page, draft_href, draft_page, whole};
use super::listed::home_page;
use super::people::people_page;
use super::projects::videos_page;
use super::video::{VideoAt, no_video, video_page};
use super::view::{View, drafts_href, home, missing, project_href};
use super::{Visitor, WebApp};
use crate::answer::Failure;
use crate::builds;
use crate::comments::{ClosedPage, CommentText, NewComment};
use crate::levels::Allowed;
use crate::records::clean_name;
use crate::server::Server;
use crate::threads::{NO_MESSAGE, Write};

fn bad(message: &str) -> Reply {
    failure(StatusCode::BAD_REQUEST, message)
}

/// The errors of the name `name`, and of `address` for the project `of` (`None` for a new one).
async fn project_errors(
    server: &Server,
    name: &str,
    address: &Result<Address, String>,
    of: Option<&ProjectId>,
) -> Result<ProjectErrors, Failure> {
    let address = match address {
        Err(refused) => Some(refused.clone()),
        Ok(address) => match server.store.owner(address.as_str()).await? {
            None => None,
            Some(Owner::Archived(_)) => {
                Some("An archived project has this address. Change it.".to_owned())
            }
            Some(Owner::Open(owner)) if Some(&owner.id) == of => None,
            Some(Owner::Open(_)) => Some("Another project has this address. Change it.".to_owned()),
        },
    };
    Ok(ProjectErrors { name: name.is_empty().then_some("Type a name."), address })
}

/// The page `back` again, with why the server refused the text.
fn text_refused(back: String, text: String) -> Reply {
    page_again(back, &TextErrors { text })
}

/// The path and the query of the page `back` of the app.
fn page_of(app: &WebApp, back: &str) -> Result<String, Reply> {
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
        && app.server.create_project(address, &name, Actor::web(&view.person.id)).await?
    {
        return Ok(redirect(project_href(address)));
    }
    let errors = project_errors(&app.server, &name, &address, None).await?;
    Ok(page_again(home(), &errors))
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
        && app.server.rename_project(&project, &name, address, &view.person.id).await?
    {
        // A page of the project moves to its main address.
        return Ok(redirect(back));
    }
    let of = Some(&project.id);
    let errors = project_errors(&app.server, &name, &address, of).await?;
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
    Ok(redirect(home()))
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
    if !app.server.rename_draft(&project, branch, &name, &view.person.id).await? {
        return Err(missing("the project has no such draft"));
    }
    Ok(redirect(draft_href(&project.address, branch)))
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
    let base = match &*base {
        "none" => None,
        base => {
            let base = CommitId::parse(base);
            Some(base.ok_or_else(|| bad("Publish needs the whole commit id of the base"))?)
        }
    };
    match app.server.git.publish(&project.id, &branch, commit, base, &view.person).await? {
        Ok(()) => Ok(redirect(draft_href(&project.address, &branch))),
        Err(why) => {
            refused(&view, &request, &project, branch, format!("Publish refused: {why}")).await
        }
    }
}

/// Writes a comment on a paragraph of a version. The page `back` shows why the text is refused.
pub async fn write_comment(
    app: WebApp,
    view: View,
    _: Request,
    body: WriteComment,
) -> Result<Reply, Reply> {
    let WriteComment { address, commit, video, chapter, number, text, back } = body;
    let project = view.unarchived(&address).await?;
    let back = page_of(&app, &back)?;
    let text = match CommentText::parse(&text, "Write the comment.") {
        Ok(text) => text,
        Err(why) => return Ok(text_refused(back, why.to_owned())),
    };
    let versions = app.server.store.versions(&project.id).await?;
    let commit = CommitId::parse(&commit).filter(|commit| version_at(&versions, commit).is_some());
    let commit = commit.ok_or_else(|| bad("a comment is on a published version"))?;
    let number = whole(number).ok_or_else(|| bad("number is the number of a paragraph"))?;
    let by = Actor::web(&view.person.id);
    let comment =
        NewComment { commit: &commit, video: &video, chapter: &chapter, number, text: &text, by };
    let said = app.server.said_video(&project.id, commit.as_str(), &video).await?;
    if app.server.write_comment(&project, said.as_ref(), comment).await?.is_none() {
        return Err(missing("the version has no such paragraph"));
    }
    Ok(redirect(back))
}

/// Closes a comment, with why. The page `back` shows why the text is refused.
pub async fn close_comment(
    app: WebApp,
    view: View,
    _: Request,
    body: CloseComment,
) -> Result<Reply, Reply> {
    let project = view.unarchived(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let text = match CommentText::parse(&body.text, "Write why you close the comment.") {
        Ok(text) => text,
        Err(why) => return Ok(text_refused(back, why.to_owned())),
    };
    app.server.close_comment(&project, &body.comment, &text, &view.person.id).await?;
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
    let text = match CommentText::parse(text, NO_MESSAGE) {
        Ok(text) => text,
        Err(why) => return Ok(text_refused(back, why.to_owned())),
    };
    let by = Actor::web(&view.person.id);
    match app.server.write_message(&project, branch, write, &text, by).await? {
        Ok(_) => Ok(redirect(back)),
        Err(why) => Ok(text_refused(back, why)),
    }
}

/// The page of a video or of a project, with a page of its closed comments.
pub async fn show_closed_comments(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowClosedComments,
) -> Result<Reply, Reply> {
    let ShowClosedComments { address, link, cursor } = body;
    let shown = Some(ClosedPage { cursor: cursor.as_deref() });
    let Some(link) = link else {
        let path = ProjectPath { address };
        let page = videos_page(&view, &path, shown).await?;
        return Ok(page_at(&aula_cloud_contract::PROJECT, &path, &(), &page));
    };
    let query = VideoQuery { at: None };
    let asked = VideoAt::read(&view.server, &link, view.person.in_web_app()).await?;
    let page = video_page(&view, &asked.ok_or_else(no_video)?, &query, shown).await?;
    if let Some(path) = WATCH.read(&link) {
        return Ok(page_at(&WATCH, &path, &query, &page));
    }
    let path = COMMIT_VIDEO.read(&link).ok_or_else(no_video)?;
    Ok(page_at(&COMMIT_VIDEO, &path, &query, &page))
}

/// The history of a branch, with more commits than the page shows.
pub async fn show_commits(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowCommits,
) -> Result<Reply, Reply> {
    let ShowCommits { address, branch, shown } = body;
    let project = view.project(&address).await?;
    let shown = whole(shown).ok_or_else(|| bad("shown is a count of commits"))?;
    let path = BranchPath { address: project.address.to_string(), branch };
    let page = commits_page(&view, &path, shown).await?;
    Ok(page_at(&aula_cloud_contract::COMMITS, &path, &(), &page))
}

/// The Code page at `link`, with the next commits of a ref.
pub async fn show_code_commits(
    app: WebApp,
    view: View,
    request: Request,
    body: ShowCodeCommits,
) -> Result<Reply, Reply> {
    let (place, request) = code_at(&app, request, &body.link)?;
    let offset = whole(body.offset).ok_or_else(|| bad("offset is a count of commits"))?;
    let project = view.project(&place.address).await?;
    let commits = Some(code::commits(&view, &project, &body.at, offset).await?);
    let page = CodeProps { commits, ..code::page(&view, place).await? };
    Ok(page_here(&request, &page, HeaderMap::new()))
}

/// The Code page at `link`, with a commit.
pub async fn show_code_commit(
    app: WebApp,
    view: View,
    request: Request,
    body: ShowCodeCommit,
) -> Result<Reply, Reply> {
    let (place, request) = code_at(&app, request, &body.link)?;
    let project = view.project(&place.address).await?;
    let commit = code::commit(&view, &project, &body.commit).await?;
    let page = CodeProps { commit, ..code::page(&view, place).await? };
    Ok(page_here(&request, &page, HeaderMap::new()))
}

/// The place of the Code page at `link`, and the request of that page.
fn code_at(app: &WebApp, request: Request, link: &str) -> Result<(Place, Request), Reply> {
    let link = page_of(app, link)?;
    let url = app.server.settings.app_url.root.join(&link)?;
    let place = Place::read(url.path()).ok_or_else(|| bad("link is a link of the code"))?;
    Ok((place, Request { url, ..request }))
}

/// The page of a build, with another page of its warnings.
pub async fn show_warnings(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowWarnings,
) -> Result<Reply, Reply> {
    let ShowWarnings { address, commit, n, group, cursor } = body;
    let group = whole(group).ok_or_else(|| bad("group is a place in the groups"))?;
    let address = view.project(&address).await?.address.to_string();
    let path = BuildPath { address, commit, n };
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
        return Ok(page_at(&aula_cloud_contract::BUILDS, &(), &(), &page));
    };
    let path = ProjectPath { address: view.project(&address).await?.address.to_string() };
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
    Ok(page_at(&aula_cloud_contract::ACTIVITY, &(), &(), &page))
}

/// The page of the people, with another page of its list.
pub async fn show_people(
    _: WebApp,
    view: View,
    _: Request,
    body: ShowPeople,
) -> Result<Reply, Reply> {
    let page = people_page(&view, body.cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::PEOPLE, &(), &(), &page))
}

/// The home page of a person with no sign-in, with another page of the listed projects. With no such project, a
/// signed-in person goes to the home page.
pub async fn show_projects(
    app: WebApp,
    visitor: Visitor,
    request: Request,
    body: ShowProjects,
) -> Result<Reply, Reply> {
    let listed = app.server.listed_projects().await?;
    if listed.is_empty() && matches!(visitor, Visitor::Person(_)) {
        return Ok(redirect(home()));
    }
    let page = home_page(&app.server, listed, body.cursor.as_deref()).await?;
    let home = Request { url: app.server.settings.app_url.root.clone(), ..request };
    Ok(page_here(&home, &page, HeaderMap::new()))
}

/// Gives a person a level.
pub async fn set_level(
    app: WebApp,
    (_, allowed): (View, Allowed),
    request: Request,
    body: SetLevel,
) -> Result<Reply, Reply> {
    let cursor = app.server.set_level(&allowed, &body.person, body.level).await?;
    // An admin can change their own level: this reads it again.
    let view = app.view(&request).await?;
    let page = people_page(&view, Some(&cursor)).await?;
    Ok(page_at(&aula_cloud_contract::PEOPLE, &(), &(), &page))
}

/// Builds a commit again, or makes the first build of a commit that has none.
pub async fn retry(app: WebApp, view: View, _: Request, body: RetryBuild) -> Result<Reply, Reply> {
    let RetryBuild { address, commit, back } = body;
    let server = &app.server;
    let project = view.unarchived(&address).await?;
    let back = back.map(|back| page_of(&app, &back)).transpose()?;
    let next = builds::retry(server, &project, &commit, Actor::web(&view.person.id)).await?;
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
    next: &BuildId,
    back: Option<String>,
) -> Result<Reply, Reply> {
    if let Some(back) = back {
        return Ok(redirect(back));
    }
    let build = server.store.build(next).await?.ok_or_else(|| missing("not found"))?;
    let n = f64::from(u32::try_from(build.n)?);
    let path = BuildPath { address: project.address.to_string(), commit, n };
    Ok(redirect(aula_cloud_contract::BUILD.href(&path, &())))
}

/// Stops a build, also of an archived project: it has a place in the queue.
pub async fn stop(app: WebApp, view: View, _: Request, body: StopBuild) -> Result<Reply, Reply> {
    let StopBuild { address, commit, n, back } = body;
    let back = page_of(&app, &back)?;
    let (_, build) = at(&view, &BuildPath { address, commit, n }).await?;
    builds::stop(&app.server, &build, Actor::web(&view.person.id)).await?;
    Ok(redirect(back))
}

/// Puts a build that waits at the top of the queue, also of an archived project.
pub async fn move_to_top(
    app: WebApp,
    view: View,
    _: Request,
    body: MoveBuildToTop,
) -> Result<Reply, Reply> {
    let MoveBuildToTop { address, commit, n, back } = body;
    let back = page_of(&app, &back)?;
    let (_, build) = at(&view, &BuildPath { address, commit, n }).await?;
    builds::move_to_top(&app.server, &build, Actor::web(&view.person.id)).await?;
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
    let (_, build) = at(&view, &BuildPath { address, commit: commit.clone(), n }).await?;
    let by = Actor::web(&view.person.id);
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
    match app.server.git.close(&project.id, &branch, commit, &view.person).await? {
        Ok(()) => Ok(redirect(drafts_href(&project.address))),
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
    let path = BranchPath { address: project.address.to_string(), branch };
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
    app.server.set_code_mode(&view.person.id, body.code_mode).await?;
    Ok(redirect(page_of(&app, &body.back)?))
}
