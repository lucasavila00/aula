//! The actions of the web app: `aula-cloud-contract` says what each does. An action
//! answers with the page to show next.
//!
//! Publish and Close can be refused because the page is old: the page of the draft then says why.

use aula_cloud_contract::{
    ArchiveProject, BranchPath, BuildPath, BuildState, CloseComment, CloseDraft, CommitVideoPath,
    CreateProject, MoveBuildToTop, PauseQueue, ProjectErrors, ProjectPath, PublishDraft,
    RenameDraft, RenameProject, RestartBuild, RetryBuild, SetCodeMode, SetLevel, SetShowArchived,
    SetVisibility, ShowActivity, ShowBuilds, ShowClosedComments, ShowCommits, ShowPeople,
    ShowProjects, ShowWarnings, StartThread, StopBuild, TextErrors, ThreadChange, VideoPath,
    VideoQuery, WriteComment, WriteMessage, is_page,
};
use aula_diagnostic::plural;
use aula_git_server::{CommitId, Error, Publish as Publishing};
use aula_inertia::{Reply, Request, failure, page_again, page_at, page_here, redirect};
use axum::http::{HeaderMap, StatusCode};

use super::activity::activity_page;
use super::builds::{at, build_page, builds_page, project_builds_page};
use super::changes::version_at;
use super::drafts::{commits_page, draft_href, draft_page, whole};
use super::listed::home_page;
use super::people::people_page;
use super::projects::videos_page;
use super::video::{VideoAt, no_video, video_page};
use super::view::{Project, View, drafts_href, home, missing, project_href, reading};
use super::{Visitor, WebApp};
use crate::activity::Actor;
use crate::answer::Failure;
use crate::builds::{self, Cause, Refused};
use crate::comments::{ClosedPage, NewComment};
use crate::levels::Allowed;
use crate::projects::{Address, Owner, ProjectId};
use crate::queue;
use crate::records::{Build, BuildId, clean_name, current, newest};
use crate::server::Server;
use crate::threads::Write;

fn bad(message: &str) -> Reply {
    failure(StatusCode::BAD_REQUEST, message)
}

/// The errors of the name `name`, and of `address` for the project `of` (`None` for a new one).
async fn project_errors(
    server: &Server,
    name: &str,
    address: Option<&Address>,
    of: Option<&ProjectId>,
) -> Result<ProjectErrors, Failure> {
    let address = match address {
        None => Some("Type an address with 1 to 63 letters, digits and hyphens."),
        Some(address) => match server.owner(address.as_str()).await? {
            None => None,
            Some(Owner::Archived) => Some("An archived project has this address. Change it."),
            Some(Owner::Open(owner)) if Some(&owner.id) == of => None,
            Some(Owner::Open(_)) => Some("Another project has this address. Change it."),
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
    let root = &app.server.settings.app.root;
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
    if let (false, Some(address)) = (name.is_empty(), &address)
        && app.server.create_project(address, &name, Actor::web(&view.person.id)).await?
    {
        return Ok(redirect(project_href(address)));
    }
    let errors = project_errors(&app.server, &name, address.as_ref(), None).await?;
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
    if let (false, Some(address)) = (name.is_empty(), &address)
        && app.server.rename_project(&project, &name, address, &view.person.id).await?
    {
        // A page of the project moves to its main address.
        return Ok(redirect(back));
    }
    let of = Some(&project.id);
    let errors = project_errors(&app.server, &name, address.as_ref(), of).await?;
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
    if project.refs.branch(branch).is_none() {
        return Err(missing("the project has no such draft"));
    }
    app.server.rename_draft(&project, branch, &name, &view.person.id).await?;
    Ok(redirect(draft_href(&project.address, branch)))
}

/// Publishes a draft at its head: a new version, with the name of the draft.
pub async fn publish(
    app: WebApp,
    view: View,
    _: Request,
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
    let server = &app.server;
    let aula = match built(server, &project.id, &commit).await? {
        Ok(aula) => aula,
        Err(why) => return refused_publish(&view, &project, branch, &why).await,
    };
    let title = server.branch_name(&project.id, &branch).await?;
    let publishing = Publishing {
        draft: &branch,
        commit: &commit,
        base: base.as_ref(),
        title: &title,
        published_by: &view.person.email,
        aula: &aula,
    };
    // A new thread has the same lock: it is counted here, or it finds a published draft. The next publish waits
    // until this version has its build.
    let _turn = server.threads.lock().await;
    let published = match server.open_threads(&project.id, &branch).await? {
        0 => reading(|| server.repositories.publish(project.id.repository(), &publishing)),
        open => Err(Error::Refused(format!(
            "the draft has {}: close each one, then publish",
            plural(open, "open comment", "open comments")
        ))),
    };
    match published {
        Ok(_) => {
            if let Some(project) = server.unarchived_now(&project.id).await? {
                let by = Actor::web(&view.person.id);
                let followed = builds::follow(server, &project, "main", by, Cause::Moved).await?;
                followed.map_err(Failure::from)?;
            }
            Ok(redirect(draft_href(&project.address, &branch)))
        }
        Err(Error::Refused(why)) => refused_publish(&view, &project, branch, &why).await,
        Err(Error::Failed(error)) => Err(error.into()),
    }
}

async fn refused_publish(
    view: &View,
    project: &Project,
    branch: String,
    why: &str,
) -> Result<Reply, Reply> {
    refused(view, project, branch, format!("Publish refused: {why}")).await
}

/// The version of aula of the build of a draft, or why the draft cannot be published.
async fn built(
    server: &Server,
    project: &ProjectId,
    commit: &CommitId,
) -> Result<Result<String, String>, Failure> {
    let builds = server.builds_of(project, commit.as_str()).await?;
    if let Some(build) = current(&builds) {
        return match server.said_of(Some(build)).await? {
            Some(said) => Ok(Ok(said.snapshot.aula)),
            None => {
                Err(format!("the build {} passed, and has no result of it", build.id.key()).into())
            }
        };
    }
    let why = match newest(&builds) {
        Some(Build { state: BuildState::Refused, error, .. }) => {
            let error = error.as_deref().unwrap_or_default();
            return Ok(Err(format!("the build of the draft was refused: {error}")));
        }
        Some(Build { state: BuildState::Stopped, .. }) => {
            "the build of the draft stopped: retry it, and publish the draft when its build passes"
        }
        Some(build) if !build.is_active() => {
            "the build of the draft failed: publish the draft when a new push fixes its errors"
        }
        _ => "the build of the draft has not ended: publish the draft when its build passes",
    };
    Ok(Err(why.to_owned()))
}

/// Writes a comment on a sentence of a version. The page `back` shows that the text is missing.
pub async fn write_comment(
    app: WebApp,
    view: View,
    _: Request,
    body: WriteComment,
) -> Result<Reply, Reply> {
    let WriteComment { address, commit, video, chapter, number, text, back } = body;
    let project = view.unarchived(&address).await?;
    let back = page_of(&app, &back)?;
    let text = text.trim();
    if text.is_empty() {
        return Ok(text_refused(back, "Write the comment.".to_owned()));
    }
    let versions = project.versions()?;
    let commit = CommitId::parse(&commit).filter(|commit| version_at(&versions, commit).is_some());
    let commit = commit.ok_or_else(|| bad("a comment is on a published version"))?;
    let number = whole(number).ok_or_else(|| bad("number is the number of a sentence"))?;
    let by = Actor::web(&view.person.id);
    let comment =
        NewComment { commit: &commit, video: &video, chapter: &chapter, number, text, by };
    let said = app.server.said(&project.id, commit.as_str()).await?;
    if app.server.write_comment(&project, said.as_ref(), comment).await?.is_none() {
        return Err(missing("the version has no such sentence"));
    }
    Ok(redirect(back))
}

/// Closes a comment, with why. The page `back` shows that the text is missing.
pub async fn close_comment(
    app: WebApp,
    view: View,
    _: Request,
    body: CloseComment,
) -> Result<Reply, Reply> {
    let project = view.unarchived(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let text = body.text.trim();
    if text.is_empty() {
        return Ok(text_refused(back, "Write why you close the comment.".to_owned()));
    }
    app.server.close_comment(&project, &body.comment, text, &view.person.id).await?;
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
    match app
        .server
        .write_message(&project, branch, write, text, Actor::web(&view.person.id))
        .await?
    {
        Ok(_) => Ok(redirect(back)),
        Err(refused) => Ok(text_refused(back, refused.why())),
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
    let asked = VideoAt::read(&link).ok_or_else(no_video)?;
    let page = video_page(&view, &asked, &query, shown).await?;
    let VideoAt { address, commit, video } = asked;
    Ok(match commit {
        Some(commit) => page_at(
            &aula_cloud_contract::COMMIT_VIDEO,
            &CommitVideoPath { address, commit: commit.to_string(), video },
            &query,
            &page,
        ),
        None => page_at(&aula_cloud_contract::VIDEO, &VideoPath { address, video }, &query, &page),
    })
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
    let home = Request { url: app.server.settings.app.root.clone(), ..request };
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
            Refused::Old(_) => "this build cannot run again now: load its page again".to_owned(),
            Refused::Draft(why) => why,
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
    let build = server.build(next).await?.ok_or_else(|| missing("not found"))?;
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
    queue::move_to_top(&app.server, &build, Actor::web(&view.person.id)).await?;
    Ok(redirect(back))
}

/// Pauses the queue of the builds, or continues it.
pub async fn pause_queue(
    app: WebApp,
    view: View,
    _: Request,
    body: PauseQueue,
) -> Result<Reply, Reply> {
    let by = Actor::web(&view.person.id);
    if body.paused {
        queue::pause(&app.server, by).await?;
    } else {
        queue::resume(&app.server, by).await?;
    }
    Ok(redirect(aula_cloud_contract::BUILDS.href(&(), &())))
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
pub async fn close(app: WebApp, view: View, _: Request, body: CloseDraft) -> Result<Reply, Reply> {
    let CloseDraft { address, branch, commit } = body;
    let project = view.unarchived(&address).await?;
    is_draft(&branch)?;
    let commit = CommitId::parse(&commit).ok_or_else(|| bad("Close needs the whole commit id"))?;
    match app.server.close_draft(&project, &branch, &commit, &view.person.id).await? {
        Ok(()) => Ok(redirect(drafts_href(&project.address))),
        Err(Error::Refused(why)) => {
            let why = format!("Close refused: {why}");
            refused(&view, &project, branch, why).await
        }
        Err(Error::Failed(error)) => Err(error.into()),
    }
}

/// The page of a draft, with which action is refused and why.
async fn refused(
    view: &View,
    project: &Project,
    branch: String,
    why: String,
) -> Result<Reply, Reply> {
    let path = BranchPath { address: project.address.to_string(), branch };
    let page = draft_page(view, &path, Some(why)).await?;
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
