//! The handler of each row of the table of the routes (`aula-cloud-contract/src/routes.rs`), the guard of each kind of
//! row, and the answer of a request.
//!
//! A new row needs its handler here, or [`Handlers`] does not compile. The first argument after the app is what the
//! guard gives for the row, so the handler of a row for anyone gets a [`Visitor`], and must answer a person with no
//! sign-in.

use std::sync::Arc;

use crate::answer::Reply;
use aula_cloud_contract::{Credential, Handlers, Refusal, cache, who};
use aula_cloud_rules::Visibility;
use aula_cloud_store::orgs::Org;
use aula_cloud_store::projects::Project;
use aula_inertia::{
    Cache, Inertia, Let, Lets, Params, Request, action_handler, endpoint_handler, failure,
    page_handler,
};
use axum::extract;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::percent_decode_str;

use crate::answer::{Failure, SAME_ORIGIN};
use crate::install_admin_panel::InstallAdmin;
use crate::media::UNLISTED;
use crate::pages::view::View;
use crate::pages::{
    Visitor, WebApp, actions, activity, closed, closed_home, code, downloads, drafts, history,
    install_admin_panel, install_settings, issues, narration, orgs, people, person_settings,
    projects, run_log, runs, video,
};
use crate::roles::Allowed;
use crate::server::{Server, health};
use crate::sign_in::Person;
use crate::strangers::Opened;
use crate::{cdn, git, mcp, media, narrator, oauth, session, web_app};

/// The routes of an install.
pub struct Routes {
    web_app: WebApp,
    table: Inertia<WebApp>,
}

impl Routes {
    pub fn new(server: &Arc<Server>) -> Self {
        let handlers = Handlers::<WebApp> {
            ORGS: page_handler(orgs::orgs),
            VIDEOS: page_handler(projects::videos),
            PROJECT: page_handler(projects::project),
            DRAFTS: page_handler(drafts::drafts),
            DRAFT: page_handler(drafts::draft),
            REVISION_VIDEO: page_handler(video::of_revision),
            DRAFT_VIDEO_CHANGES: page_handler(drafts::video),
            COMMITS: page_handler(drafts::commits),
            COMMIT: page_handler(drafts::commit),
            ISSUES: page_handler(issues::issues),
            HISTORY: page_handler(history::history),
            VERSION: page_handler(history::version),
            VERSION_VIDEO: page_handler(video::of_version),
            VERSION_VIDEO_CHANGES: page_handler(history::video),
            PROJECT_SETTINGS: page_handler(projects::settings),
            TREE_ROOT: page_handler(code::root),
            TREE: page_handler(code::folder),
            BLOB: page_handler(code::file),
            PROJECT_RUNS: page_handler(runs::project_runs),
            RUN: page_handler(runs::run),
            RUNS: page_handler(runs::runs),
            ACTIVITY: page_handler(activity::activity),
            ORG_DRAFTS: page_handler(drafts::org_drafts),
            ORG_ISSUES: page_handler(issues::org_issues),
            NARRATION: page_handler(narration::narration),
            PEOPLE: page_handler(people::people),
            ORG_SETTINGS: page_handler(orgs::settings),
            DOWNLOADS: page_handler(downloads::downloads),
            WATCH: page_handler(video::watch),

            CREATE_ORG: action_handler(orgs::create),
            RENAME_ORG: action_handler(orgs::rename),
            SET_AUTO_JOIN: action_handler(orgs::set_auto_join),
            TRANSFER_ORG: action_handler(orgs::transfer),
            CREATE_PROJECT: action_handler(actions::create),
            RENAME_PROJECT: action_handler(actions::rename),
            ARCHIVE_PROJECT: action_handler(actions::archive),
            SET_VISIBILITY: action_handler(actions::set_visibility),
            MAKE_COPY: action_handler(actions::make_copy),
            COPY_NOW: action_handler(actions::copy_now),
            REMOVE_COPY: action_handler(actions::remove_copy),
            RENAME_DRAFT: action_handler(actions::rename_draft),
            PUBLISH_DRAFT: action_handler(actions::publish),
            CLOSE_DRAFT: action_handler(actions::close),
            WRITE_ISSUE: action_handler(actions::write_issue),
            CLOSE_ISSUE: action_handler(actions::close_issue),
            WRITE_COMMENT: action_handler(actions::write_comment),
            ANSWER_COMMENT: action_handler(actions::answer_comment),
            CHANGE_COMMENT: action_handler(actions::change_comment),
            SET_ROLE: action_handler(people::set_role),
            ADD_MEMBER: action_handler(people::add),
            REMOVE_MEMBER: action_handler(people::remove),
            LEAVE_ORG: action_handler(orgs::leave),
            INSTALL_SETTINGS: page_handler(install_settings::page),
            INSTALL_ORGS: page_handler(install_admin_panel::orgs),
            INSTALL_PEOPLE: page_handler(install_admin_panel::people),
            INSTALL_ACTIVITY: page_handler(install_admin_panel::activity),
            SAVE_INSTALL_SETTINGS: action_handler(install_settings::save),
            SET_OWNER: action_handler(install_admin_panel::set_owner),
            RETRY_RUN: action_handler(actions::retry),
            STOP_RUN: action_handler(actions::stop),
            MOVE_RUN_TO_TOP: action_handler(actions::move_to_top),
            PERSON_SETTINGS: page_handler(person_settings::page),
            SET_LANGUAGE: action_handler(person_settings::set_language),
            SET_CODE_MODE: action_handler(person_settings::set_code_mode),
            SIGN_OUT: action_handler(session::sign_out),

            HEALTH: endpoint_handler(health),
            APP_FILE: endpoint_handler(web_app::file),
            CDN_FILE: endpoint_handler(cdn::file),
            RAW_CODE: endpoint_handler(code::raw),
            DOWNLOAD: endpoint_handler(downloads::file),
            DOWNLOAD_LINK: endpoint_handler(downloads::file_of_link),
            KNOWN_EMAILS: endpoint_handler(people::known_emails),
            CHANGED_LINES: endpoint_handler(code::lines),
            RUN_LOG: endpoint_handler(run_log::lines),
            RAW_RUN_LOG: endpoint_handler(run_log::raw),
            LOGIN: endpoint_handler(session::login),
            CALLBACK: endpoint_handler(session::callback),
            AUTHORIZE: endpoint_handler(oauth::authorize),
            OAUTH_SERVER: endpoint_handler(oauth::authorization_server),
            OAUTH_RESOURCE: endpoint_handler(oauth::protected_resource),
            REGISTER: endpoint_handler(oauth::register),
            TOKEN: endpoint_handler(oauth::token),
            MCP: endpoint_handler(oauth::tools),
            NARRATION_VOICES: endpoint_handler(narrator::voices),
            NARRATION_SPEECH: endpoint_handler(narrator::speech),
            GIT: endpoint_handler(git::answer),
            EMBED: endpoint_handler(media::embed),
            WATCH_FILE: endpoint_handler(media::watch_file),
            PLAYER_FILE: endpoint_handler(media::player_file),
            SITE_FILE: endpoint_handler(media::site_file),
            CARD_FILE: endpoint_handler(media::card_file),
        };
        let web_app = WebApp { server: server.clone(), tools: mcp::service(server.clone()) };
        Self { web_app, table: handlers.table() }
    }

    /// The answer of a request. Only this writes `Cache-Control`: a handler gives none.
    pub async fn answer(&self, request: extract::Request) -> Response {
        let path = request.uri().path().to_owned();
        let mut answer = self.found(request).await.into_response();
        let (name, value) = SAME_ORIGIN;
        answer.headers_mut().entry(name).or_insert(value);
        media::guard(&path, &mut answer);
        let keeps = HeaderValue::from_static(cache_control(&path, answer.status()));
        answer.headers_mut().insert(header::CACHE_CONTROL, keeps);
        answer
    }

    async fn found(&self, request: extract::Request) -> Result<Response, Failure> {
        let (parts, body) = request.into_parts();
        let asked = Request::new(&self.web_app, &parts);
        let request = extract::Request::from_parts(parts, body);
        if let Some(answer) = self.table.fetch(&self.web_app, request).await? {
            return Ok(answer);
        }
        let reply = failure(StatusCode::NOT_FOUND, Refusal::NotFound);
        Ok(aula_inertia::answer(&self.web_app, &asked, reply).await?)
    }
}

/// The `Cache-Control` of the answer with `status` at `path` (ADR 44). A cache keeps only a file that never changes, and
/// only when the row of the path says so. The page of a video is at a folder, so its name has no hash.
fn cache_control(path: &str, status: StatusCode) -> &'static str {
    let file_path = percent_decode_str(path.trim_start_matches('/')).decode_utf8_lossy();
    let file =
        matches!(status, StatusCode::OK | StatusCode::PARTIAL_CONTENT | StatusCode::NOT_MODIFIED)
            && aula_cdn::never_changes(&file_path);
    match cache(path) {
        Cache::CdnAndBrowser if file => aula_cdn::IMMUTABLE,
        Cache::BrowserOnly if file => "private, max-age=31536000, immutable",
        Cache::CdnAndBrowser | Cache::BrowserOnly | Cache::Nobody => "private, no-store",
    }
}

impl Lets<who::Anyone> for WebApp {
    type Asker = ();

    async fn let_in(&self, _: &who::Anyone, _: &Request, _: &Params) -> Result<Let<()>, Reply> {
        Ok(Let::new(()))
    }
}

impl Lets<who::SignedInOrStranger> for WebApp {
    type Asker = Option<Person>;

    async fn let_in(
        &self,
        _: &who::SignedInOrStranger,
        request: &Request,
        _: &Params,
    ) -> Result<Let<Option<Person>>, Reply> {
        Ok(Let::new(self.person(request).await?))
    }
}

impl Lets<who::SignedIn> for WebApp {
    type Asker = Person;

    async fn let_in(
        &self,
        _: &who::SignedIn,
        request: &Request,
        _: &Params,
    ) -> Result<Let<Person>, Reply> {
        let person = self.person(request).await?;
        Ok(Let::new(person.ok_or_else(|| closed(None, request))?))
    }
}

impl Lets<who::InstallAdmin> for WebApp {
    type Asker = InstallAdmin;

    async fn let_in(
        &self,
        _: &who::InstallAdmin,
        request: &Request,
        _: &Params,
    ) -> Result<Let<InstallAdmin>, Reply> {
        let person = self.person(request).await?.ok_or_else(|| closed(None, request))?;
        Ok(Let::new(InstallAdmin::check(&self.server, person)?))
    }
}

impl Lets<who::PersonOrStranger> for WebApp {
    type Asker = Visitor;

    /// The home page of an organization that does not exist is that of one with nothing for a stranger. So a stranger stays at
    /// an old address: a redirect would tell that there is an organization.
    async fn let_in(
        &self,
        _: &who::PersonOrStranger,
        request: &Request,
        params: &Params,
    ) -> Result<Let<Visitor>, Reply> {
        let visitor = self.visitor(request, params).await?;
        let visitor = visitor.map_err(|person| closed_home(person.as_ref(), request))?;
        let main = match &visitor {
            Visitor::Person(view) => main_org(&view.member.org, params),
            Visitor::Stranger(..) => None,
        };
        Ok(Let { main, ..Let::new(visitor) })
    }
}

impl Lets<who::PersonOrStrangerIfListed> for WebApp {
    type Asker = Visitor<Project>;

    async fn let_in(
        &self,
        _: &who::PersonOrStrangerIfListed,
        request: &Request,
        params: &Params,
    ) -> Result<Let<Visitor<Project>>, Reply> {
        let stranger = match self.known(request, params).await? {
            Visitor::Person(view) => {
                let main = main_address(&view, params).await?;
                return Ok(Let { main, ..Let::new(Visitor::Person(view)) });
            }
            Visitor::Stranger(stranger, ()) => stranger,
        };
        let address = params.get("address").unwrap_or_default();
        let project = self.server.listed(&stranger.org.id, address).await?;
        let project = project.ok_or_else(|| closed(stranger.person.as_ref(), request))?;
        let main = main_org(&stranger.org, params).or_else(|| {
            Some(("address", project.address.to_string())).filter(|(_, main)| main != address)
        });
        Ok(Let { main, ..Let::new(Visitor::Stranger(stranger, project)) })
    }
}

impl WebApp {
    /// Who asks for a path of an organization that exists.
    async fn known(&self, request: &Request, params: &Params) -> Result<Visitor, Reply> {
        let visitor = self.visitor(request, params).await?;
        visitor.map_err(|person| closed(person.as_ref(), request))
    }

    /// The view of a person. Each other person gets the answer of a closed page.
    async fn view(&self, request: &Request, params: &Params) -> Result<View, Reply> {
        match self.known(request, params).await? {
            Visitor::Person(view) => Ok(view),
            Visitor::Stranger(stranger, ()) => Err(closed(stranger.person.as_ref(), request)),
        }
    }
}

impl Lets<who::Person> for WebApp {
    type Asker = View;

    async fn let_in(
        &self,
        _: &who::Person,
        request: &Request,
        params: &Params,
    ) -> Result<Let<View>, Reply> {
        let view = self.view(request, params).await?;
        let main = main_address(&view, params).await?;
        Ok(Let { main, ..Let::new(view) })
    }
}

impl Lets<who::EachRole> for WebApp {
    type Asker = View;

    async fn let_in(
        &self,
        _: &who::EachRole,
        request: &Request,
        params: &Params,
    ) -> Result<Let<View>, Reply> {
        self.let_in(&who::Person, request, params).await
    }
}

impl Lets<who::With> for WebApp {
    type Asker = (View, Allowed);

    async fn let_in(
        &self,
        who: &who::With,
        request: &Request,
        params: &Params,
    ) -> Result<Let<(View, Allowed)>, Reply> {
        let view = self.view(request, params).await?;
        let allowed = view.member.allow(who.0);
        let allowed = allowed.map_err(|why| failure(StatusCode::FORBIDDEN, why))?;
        let main = main_address(&view, params).await?;
        Ok(Let { main, ..Let::new((view, allowed)) })
    }
}

impl Lets<who::PersonOrStrangerIfPublic> for WebApp {
    type Asker = Visitor<Opened>;

    /// A closed link id gets the answer of a closed page for each reason, with nothing more. A search engine can list only a
    /// video of a listed project.
    async fn let_in(
        &self,
        _: &who::PersonOrStrangerIfPublic,
        request: &Request,
        params: &Params,
    ) -> Result<Let<Visitor<Opened>>, Reply> {
        let stranger = match self.known(request, params).await? {
            Visitor::Person(view) => {
                let main = main_org(&view.member.org, params);
                return Ok(Let { main, ..Let::new(Visitor::Person(view)) });
            }
            Visitor::Stranger(stranger, ()) => stranger,
        };
        let link_id = params.get("linkId").unwrap_or_default();
        let opened = self.server.opens(&stranger.org.id, link_id).await?;
        let opened = opened.ok_or_else(|| closed(stranger.person.as_ref(), request))?;
        let headers = match opened.project.visibility {
            Visibility::PublicListed => HeaderMap::new(),
            Visibility::PublicUnlisted | Visibility::Private => HeaderMap::from_iter([UNLISTED]),
        };
        let main = main_org(&stranger.org, params);
        Ok(Let { main, headers, asker: Visitor::Stranger(stranger, opened) })
    }
}

impl Lets<who::CredentialHolder> for WebApp {
    type Asker = ();

    async fn let_in(
        &self,
        who: &who::CredentialHolder,
        _: &Request,
        _: &Params,
    ) -> Result<Let<()>, Reply> {
        Ok(Let { headers: headers_of(who.0), ..Let::new(()) })
    }
}

impl Lets<who::CredentialHolderInOrg> for WebApp {
    type Asker = Option<Org>;

    /// The organization can have an old address: a program does not always follow a redirect. `None`: there is no such
    /// organization, and the handler refuses it as a wrong credential.
    async fn let_in(
        &self,
        who: &who::CredentialHolderInOrg,
        _: &Request,
        params: &Params,
    ) -> Result<Let<Option<Org>>, Reply> {
        let org = self.server.store.org(params.get("org").unwrap_or_default()).await?;
        Ok(Let { headers: headers_of(who.0), ..Let::new(org) })
    }
}

/// The headers of each answer to a holder of `credential`.
fn headers_of(credential: Credential) -> HeaderMap {
    match credential {
        Credential::LinkId => HeaderMap::from_iter([UNLISTED]),
        Credential::Session
        | Credential::CardToken
        | Credential::DownloadToken
        | Credential::NarrationUrl
        | Credential::Bearer
        | Credential::ClientSecret
        | Credential::GitToken => HeaderMap::new(),
    }
}

/// The main address of `org`, when `{org}` is another one. A page goes to it first, and then to that of the project.
fn main_org(org: &Org, params: &Params) -> Option<(&'static str, String)> {
    let main = org.address.to_string();
    (params.get("org") != Some(&*main)).then_some(("org", main))
}

/// The main address of the organization of a person, or that of the project of `{address}`, when the path has another one.
async fn main_address(
    view: &View,
    params: &Params,
) -> Result<Option<(&'static str, String)>, Failure> {
    let main = main_org(&view.member.org, params);
    let Some(address) = params.get("address").filter(|_| main.is_none()) else { return Ok(main) };
    let project = view.server.readable(address, &view.member.reader()).await?;
    let main = project.map(|project| project.address.to_string());
    Ok(main.filter(|main| main != address).map(|main| ("address", main)))
}
