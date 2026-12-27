//! The handler of each row of the table of the routes (`aula-cloud-contract/src/routes.rs`), the guard of each kind of
//! row, and the answer of a request.
//!
//! A new row needs its handler here, or [`Handlers`] does not compile. The first argument after the app is what the
//! guard gives for the row, so the handler of a row for anyone gets a [`Visitor`], and must answer a person with no
//! sign-in.

use std::sync::Arc;

use aula_cloud_contract::{Credential, Handlers, Visibility, cache, who};
use aula_cloud_store::projects::Project;
use aula_inertia::{
    Cache, Inertia, Let, Lets, Params, Reply, Request, action_handler, endpoint_handler, failure,
    page_handler,
};
use axum::extract;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::percent_decode_str;

use crate::answer::{Failure, SAME_ORIGIN};
use crate::levels::Allowed;
use crate::media::UNLISTED;
use crate::pages::view::View;
use crate::pages::{
    Visitor, WebApp, actions, activity, build_log, builds, code, downloads, drafts, history,
    issues, narration_urls, people, playlist, projects, spaces, video,
};
use crate::server::{Server, health};
use crate::spaces::Space;
use crate::strangers::Opened;
use crate::{cdn, git, media, narrator, oauth, session, web_app};

/// The routes of an install.
pub struct Routes {
    web_app: WebApp,
    table: Inertia<WebApp>,
}

impl Routes {
    pub fn new(server: &Arc<Server>) -> Self {
        let handlers = Handlers::<WebApp> {
            SPACES: page_handler(spaces::spaces),
            VIDEOS: page_handler(projects::videos),
            PROJECT: page_handler(projects::project),
            DRAFTS: page_handler(drafts::drafts),
            DRAFT: page_handler(drafts::draft),
            DRAFT_VIDEO: page_handler(drafts::video),
            COMMITS: page_handler(drafts::commits),
            COMMIT: page_handler(drafts::commit),
            PLAYLIST: page_handler(playlist::playlist),
            COMMIT_PLAYLIST: page_handler(playlist::commit_playlist),
            ISSUES: page_handler(issues::issues),
            HISTORY: page_handler(history::history),
            VERSION: page_handler(history::version),
            VERSION_VIDEO: page_handler(history::video),
            PROJECT_SETTINGS: page_handler(projects::settings),
            TREE_ROOT: page_handler(code::root),
            TREE: page_handler(code::folder),
            BLOB: page_handler(code::file),
            PROJECT_BUILDS: page_handler(builds::project_builds),
            BUILD: page_handler(builds::build),
            BUILDS: page_handler(builds::builds),
            ACTIVITY: page_handler(activity::activity),
            PEOPLE: page_handler(people::people),
            DOWNLOADS: page_handler(downloads::downloads),
            NARRATION_URLS: page_handler(narration_urls::narration_urls),
            COMMIT_VIDEO: page_handler(video::commit_video),
            WATCH: page_handler(video::watch),

            CREATE_PROJECT: action_handler(actions::create),
            RENAME_PROJECT: action_handler(actions::rename),
            ARCHIVE_PROJECT: action_handler(actions::archive),
            SET_VISIBILITY: action_handler(actions::set_visibility),
            RENAME_DRAFT: action_handler(actions::rename_draft),
            PUBLISH_DRAFT: action_handler(actions::publish),
            CLOSE_DRAFT: action_handler(actions::close),
            WRITE_ISSUE: action_handler(actions::write_issue),
            CLOSE_ISSUE: action_handler(actions::close_issue),
            START_THREAD: action_handler(actions::start_thread),
            WRITE_MESSAGE: action_handler(actions::write_message),
            SHOW_ISSUES: action_handler(issues::show),
            SHOW_CLOSED_ISSUES: action_handler(actions::show_closed_issues),
            SHOW_COMMITS: action_handler(actions::show_commits),
            SHOW_BUILDS: action_handler(actions::show_builds),
            SHOW_WARNINGS: action_handler(actions::show_warnings),
            SHOW_ACTIVITY: action_handler(actions::show_activity),
            SHOW_PEOPLE: action_handler(actions::show_people),
            SHOW_NARRATION_URLS: action_handler(actions::show_narration_urls),
            SHOW_PROJECTS: action_handler(actions::show_projects),
            SET_LEVEL: action_handler(actions::set_level),
            RETRY_BUILD: action_handler(actions::retry),
            STOP_BUILD: action_handler(actions::stop),
            RESTART_BUILD: action_handler(actions::restart),
            MOVE_BUILD_TO_TOP: action_handler(actions::move_to_top),
            SHOW_DOWNLOADS: action_handler(downloads::show),
            STOP_DOWNLOAD: action_handler(downloads::stop),
            MOVE_DOWNLOAD_TO_TOP: action_handler(downloads::move_to_top),
            SET_CODE_MODE: action_handler(actions::code_mode),
            SET_SHOW_ARCHIVED: action_handler(actions::show_archived),
            SIGN_OUT: action_handler(session::sign_out),

            HEALTH: endpoint_handler(health),
            APP_FILE: endpoint_handler(web_app::file),
            CDN_FILE: endpoint_handler(cdn::file),
            RAW_CODE: endpoint_handler(code::raw),
            DOWNLOAD: endpoint_handler(downloads::file),
            DOWNLOAD_LINK: endpoint_handler(downloads::file_of_link),
            BUILD_LOG: endpoint_handler(build_log::lines),
            RAW_BUILD_LOG: endpoint_handler(build_log::raw),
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
        let web_app = WebApp { server: server.clone() };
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
        let reply = failure(StatusCode::NOT_FOUND, "not found");
        Ok(aula_inertia::answer(&self.web_app, &asked, reply).await?)
    }
}

/// The `Cache-Control` of the answer with `status` at `path` (ADR 44). A cache keeps only a file whose name has a hash, and
/// only when the row of the path says so. The page of a video is at a folder, so its name has no hash.
fn cache_control(path: &str, status: StatusCode) -> &'static str {
    let file =
        matches!(status, StatusCode::OK | StatusCode::PARTIAL_CONTENT | StatusCode::NOT_MODIFIED)
            && aula_cdn::has_hash(&percent_decode_str(path).decode_utf8_lossy());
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

impl Lets<who::AnyoneInSpace> for WebApp {
    type Asker = Space;

    async fn let_in(
        &self,
        _: &who::AnyoneInSpace,
        _: &Request,
        params: &Params,
    ) -> Result<Let<Space>, Reply> {
        Ok(Let::new(self.space(params).await?))
    }
}

impl Lets<who::PersonOrStranger> for WebApp {
    type Asker = Visitor;

    async fn let_in(
        &self,
        _: &who::PersonOrStranger,
        request: &Request,
        params: &Params,
    ) -> Result<Let<Visitor>, Reply> {
        let space = self.space(params).await?;
        let view = self.visitor(space.clone(), request).await?;
        Ok(Let::new(view.map_or_else(|| Visitor::Stranger(space, ()), Visitor::Person)))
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
        let space = self.space(params).await?;
        if let Some(view) = self.visitor(space.clone(), request).await? {
            let main = main_address(&view, params).await?;
            return Ok(Let { main, ..Let::new(Visitor::Person(view)) });
        }
        let address = params.get("address").ok_or_else(|| self.sign_in(&space, request))?;
        let project = self.server.listed(&space.id, address).await?;
        let project = project.ok_or_else(|| self.sign_in(&space, request))?;
        let main =
            Some(("address", project.address.to_string())).filter(|(_, main)| main != address);
        Ok(Let { main, ..Let::new(Visitor::Stranger(space, project)) })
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
        let view = self.view(self.space(params).await?, request).await?;
        let main = main_address(&view, params).await?;
        Ok(Let { main, ..Let::new(view) })
    }
}

impl Lets<who::Admin> for WebApp {
    type Asker = (View, Allowed);

    async fn let_in(
        &self,
        who: &who::Admin,
        request: &Request,
        params: &Params,
    ) -> Result<Let<(View, Allowed)>, Reply> {
        let view = self.view(self.space(params).await?, request).await?;
        let allowed = view.member.allow(who.0)?;
        Ok(Let::new((view, allowed)))
    }
}

impl Lets<who::PersonOrStrangerIfPublic> for WebApp {
    type Asker = Visitor<Opened>;

    /// A closed link id gets the sign-in for each reason, with nothing more. A search engine can list only a video of a listed
    /// project.
    async fn let_in(
        &self,
        _: &who::PersonOrStrangerIfPublic,
        request: &Request,
        params: &Params,
    ) -> Result<Let<Visitor<Opened>>, Reply> {
        let space = self.space(params).await?;
        if let Some(view) = self.visitor(space.clone(), request).await? {
            return Ok(Let::new(Visitor::Person(view)));
        }
        let link_id = params.get("linkId").unwrap_or_default();
        let opened = self.server.opens(&space.id, link_id).await?;
        let opened = opened.ok_or_else(|| self.sign_in(&space, request))?;
        let headers = match opened.project.visibility {
            Visibility::PublicListed => HeaderMap::new(),
            Visibility::PublicUnlisted | Visibility::Private => HeaderMap::from_iter([UNLISTED]),
        };
        Ok(Let { headers, ..Let::new(Visitor::Stranger(space, opened)) })
    }
}

impl Lets<who::CredentialHolder> for WebApp {
    type Asker = Space;

    async fn let_in(
        &self,
        who: &who::CredentialHolder,
        _: &Request,
        params: &Params,
    ) -> Result<Let<Space>, Reply> {
        let space = self.space(params).await?;
        let headers = match who.0 {
            Credential::LinkId => HeaderMap::from_iter([UNLISTED]),
            Credential::Session
            | Credential::CardToken
            | Credential::DownloadToken
            | Credential::NarrationUrl
            | Credential::Bearer
            | Credential::ClientSecret
            | Credential::GitToken => HeaderMap::new(),
        };
        Ok(Let { headers, ..Let::new(space) })
    }
}

/// The main address of the project of `{address}`, when `{address}` is another one of a project that the person can
/// read.
async fn main_address(
    view: &View,
    params: &Params,
) -> Result<Option<(&'static str, String)>, Failure> {
    let Some(address) = params.get("address") else { return Ok(None) };
    let project = view.server.readable(address, &view.member.in_web_app()).await?;
    let main = project.map(|project| project.address.to_string());
    Ok(main.filter(|main| main != address).map(|main| ("address", main)))
}
