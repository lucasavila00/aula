//! The web app: its pages, its actions, and the pictures of its videos. `aula-cloud-contract` declares the
//! pages and the actions, and the browser renders them.
//!
//! Each page reads git, the database and the stored files again: nothing is kept between two requests.

mod actions;
mod activity;
mod builds;
pub mod changes;
mod code;
pub mod drafts;
mod history;
mod people;
mod playlist;
mod projects;
#[cfg(test)]
pub mod tests;
mod video;
pub mod view;

use std::io::Read as _;
use std::sync::{Arc, LazyLock};

use aula_cloud_contract::{Actions, ErrorProps, Pages, web_app};
use aula_inertia::{
    App, Fault, Inertia, Reply, action_handler, away, failure, page_handler, redirect,
};
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use url::Url;

use self::view::{bar_of_error, reading};
use crate::answer::{Failure, text};
use crate::projects::Address;
use crate::readers;
use crate::server::Server;
use crate::session;
use crate::sign_in::{Person, Renewed};

/// The state of the handlers of the pages.
#[derive(Clone)]
pub struct WebApp {
    pub server: Arc<Server>,
}

impl WebApp {
    /// The person who asks. With no sign-in, the browser signs in and comes back.
    async fn person(&self, request: &aula_inertia::Request) -> Result<Person, Reply> {
        self.signed_in(request).await?.ok_or_else(|| to_sign_in(self, request))
    }

    /// The person who asks, or `None` for a reader: a request with no sign-in that `Server::opens` lets in. Each
    /// other request with no sign-in signs in and comes back.
    async fn asker(&self, request: &aula_inertia::Request) -> Result<Option<Person>, Reply> {
        let person = self.signed_in(request).await?;
        let asked = readers::Asked::App { method: &request.method, path: request.url.path() };
        if person.is_none() && !self.server.opens(asked).await? {
            return Err(to_sign_in(self, request));
        }
        Ok(person)
    }

    /// The signed-in person who asks.
    async fn signed_in(&self, request: &aula_inertia::Request) -> Result<Option<Person>, Reply> {
        match self.server.person(&request.headers).await? {
            Renewed::Signed(person) => Ok(Some(person)),
            Renewed::Unavailable => {
                let reason = self.server.try_again().to_string();
                Err(failure(StatusCode::SERVICE_UNAVAILABLE, reason))
            }
            Renewed::Ended => Ok(None),
        }
    }
}

/// The link to sign in, and come back to the page of `request`.
fn sign_in_link(app: &WebApp, request: &aula_inertia::Request) -> String {
    format!("/login?next={}", utf8_percent_encode(&back_of(app, request), COMPONENT))
}

/// The answer to a request with no sign-in for all that a reader cannot open. It does not say what is there.
fn to_sign_in(app: &WebApp, request: &aula_inertia::Request) -> Reply {
    away(sign_in_link(app, request), HeaderMap::new())
}

/// Where the browser goes after the sign-in that `request` needs: its own path and query. An action has no
/// page at its path, so its request goes back to the page that sent it (`Referer`).
fn back_of(app: &WebApp, request: &aula_inertia::Request) -> String {
    if request.method == Method::GET || request.method == Method::HEAD {
        return request.path();
    }
    let root = &app.server.settings.app.root;
    let page = request.headers.get(header::REFERER).and_then(|page| page.to_str().ok());
    let page = page.and_then(|page| Url::parse(page).ok());
    let page = page.filter(|page| page.origin() == root.origin());
    page.map_or_else(
        || "/".to_owned(),
        |page| page[url::Position::BeforePath..url::Position::AfterQuery].to_owned(),
    )
}

/// The pages and the actions, each with its handler.
pub static PAGES: LazyLock<Inertia<WebApp>> = LazyLock::new(|| {
    let pages = Pages {
        VIDEOS: page_handler(projects::videos),
        PROJECT: page_handler(projects::project),
        DRAFTS: page_handler(drafts::drafts),
        DRAFT: page_handler(drafts::draft),
        DRAFT_VIDEO: page_handler(drafts::video),
        COMMITS: page_handler(drafts::commits),
        COMMIT: page_handler(drafts::commit),
        PLAYLIST: page_handler(playlist::playlist),
        COMMIT_PLAYLIST: page_handler(playlist::commit_playlist),
        HISTORY: page_handler(history::history),
        VERSION: page_handler(history::version),
        VERSION_VIDEO: page_handler(history::video),
        TREE_ROOT: page_handler(code::root),
        TREE: page_handler(code::folder),
        BLOB: page_handler(code::file),
        PROJECT_BUILDS: page_handler(builds::project_builds),
        BUILDS: page_handler(builds::builds),
        ACTIVITY: page_handler(activity::activity),
        PEOPLE: page_handler(people::people),
        BUILD: page_handler(builds::build),
        VIDEO: page_handler(video::video),
    };
    let actions = Actions {
        CREATE_PROJECT: action_handler(actions::create),
        RENAME_PROJECT: action_handler(actions::rename),
        ARCHIVE_PROJECT: action_handler(actions::archive),
        SET_VISIBILITY: action_handler(actions::set_visibility),
        RENAME_DRAFT: action_handler(actions::rename_draft),
        CLOSE_DRAFT: action_handler(actions::close),
        PUBLISH_DRAFT: action_handler(actions::publish),
        WRITE_COMMENT: action_handler(actions::write_comment),
        CLOSE_COMMENT: action_handler(actions::close_comment),
        START_THREAD: action_handler(actions::start_thread),
        WRITE_MESSAGE: action_handler(actions::write_message),
        SHOW_COMMITS: action_handler(actions::show_commits),
        SHOW_WARNINGS: action_handler(actions::show_warnings),
        SHOW_ACTIVITY: action_handler(actions::show_activity),
        SHOW_PEOPLE: action_handler(actions::show_people),
        SET_LEVEL: action_handler(actions::set_level),
        RETRY_BUILD: action_handler(actions::retry),
        SET_CODE_MODE: action_handler(actions::code_mode),
        SIGN_OUT: action_handler(session::sign_out),
    };
    web_app(pages, actions)
});

impl App for WebApp {
    type Error = ErrorProps;

    fn version(&self) -> &str {
        &self.server.web_app.version
    }

    fn url(&self) -> &Url {
        &self.server.settings.app.root
    }

    fn document(&self, page: &str) -> String {
        self.server.web_app.document.replace("<!--page-->", page)
    }

    async fn guard(&self, request: &aula_inertia::Request) -> Result<(), Reply> {
        self.asker(request).await.map(|_| ())
    }

    async fn error(
        &self,
        request: &aula_inertia::Request,
        status: StatusCode,
        message: String,
    ) -> Result<ErrorProps, Fault> {
        // The page of an error is also for a reader, and for a person whom the guard did not let in.
        let person = match self.server.person(&request.headers).await {
            Ok(Renewed::Signed(person)) => Some(person),
            _ => None,
        };
        let bar = bar_of_error(&self.server, person.as_ref(), sign_in_link(self, request));
        Ok(ErrorProps { bar, status: status.as_u16(), message })
    }
}

/// What `encodeURIComponent` of a browser writes with `%`.
const COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

/// The answer of each path of the web app, and of a path that does not exist.
pub async fn page(
    State(server): State<Arc<Server>>,
    request: Request,
) -> Result<Response, Failure> {
    let app = WebApp { server };
    let (parts, body) = request.into_parts();
    let request = aula_inertia::Request::new(&app, &parts);
    let path = parts.uri.path();
    if let Some(asked) = Asked::of(path)
        && let Some(project) = app.server.project_at(&asked.address).await?
    {
        // A link of an archived project is gone. With no sign-in, the answer is that of no project.
        if project.archived && asked.start == LINKS {
            let gone = format!("the project {} is archived", asked.address);
            let reply = match app.guard(&request).await {
                Ok(()) => failure(StatusCode::NOT_FOUND, gone),
                Err(reply) => reply,
            };
            return Ok(PAGES.reply(&app, &request, reply).await?);
        }
        let reads = request.method == Method::GET || request.method == Method::HEAD;
        if !project.archived && project.address.as_str() != asked.address && reads {
            let reply = match app.guard(&request).await {
                Ok(()) => redirect(asked.at(&project.address, parts.uri.query())),
                Err(reply) => reply,
            };
            return Ok(PAGES.reply(&app, &request, reply).await?);
        }
    }
    if let Some(answer) = PAGES.fetch(&app, &request, body).await? {
        return Ok(answer);
    }
    if !in_web_app(path) {
        return Ok(text(StatusCode::NOT_FOUND, "not found"));
    }
    let asker = match app.asker(&request).await {
        Ok(asker) => asker,
        Err(reply) => return Ok(PAGES.reply(&app, &request, reply).await?),
    };
    if let Some(picture) = path.strip_prefix("/stills/") {
        if request.method != Method::GET && request.method != Method::HEAD {
            return Ok(StatusCode::METHOD_NOT_ALLOWED.into_response());
        }
        if let Some(answer) = still(&app.server, picture, asker.is_some()).await? {
            return Ok(answer);
        }
    }
    let reply = failure(StatusCode::NOT_FOUND, "not found");
    Ok(PAGES.reply(&app, &request, reply).await?)
}

/// Whether `path` is in the web app: a page, an action or a picture, also one that does not exist.
fn in_web_app(path: &str) -> bool {
    const PREFIXES: [&str; 7] =
        ["/projects/", "/activity", "/people", "/builds", "/r/", "/actions/", "/stills/"];
    path == "/" || path == "/projects" || PREFIXES.iter().any(|prefix| path.starts_with(prefix))
}

/// The start of the path of a video link.
const LINKS: &str = "/r/";
/// The start of the path of a page of a project.
const PROJECTS: &str = "/projects/";
/// What the rest of a link writes with `%`: a `/` stays, and an `@`, as a path allows them.
const REST: &AsciiSet = &COMPONENT.remove(b'/').remove(b'@').remove(b':');

/// The address in the path of a page of a project or of a video link.
struct Asked {
    start: &'static str,
    address: String,
    /// The path after the address.
    rest: String,
}

impl Asked {
    fn of(path: &str) -> Option<Self> {
        let decoded = |text| percent_decode_str(text).decode_utf8().ok();
        if let Some(link) = path.strip_prefix(LINKS) {
            // The page of a video link decodes its whole path (`/r/finance%2Fvideo/`), so this does too.
            let link = decoded(link)?;
            let (address, _) = link.split_once('/')?;
            let rest = utf8_percent_encode(&link[address.len()..], REST).to_string();
            return Some(Self { start: LINKS, address: address.to_owned(), rest });
        }
        let page = path.strip_prefix(PROJECTS)?;
        let (address, rest) = page.split_at(page.find('/').unwrap_or(page.len()));
        let address = decoded(address)?.into_owned();
        Some(Self { start: PROJECTS, address, rest: rest.to_owned() })
    }

    /// The same page, at the address `address`.
    fn at(&self, address: &Address, query: Option<&str>) -> String {
        let query = query.map(|query| format!("?{query}")).unwrap_or_default();
        format!("{}{address}{}{query}", self.start, self.rest)
    }
}

/// The picture of a video: `<address>/<name>`. Its name has a hash of its bytes. `private`: a signed-in person
/// asks.
async fn still(server: &Server, path: &str, private: bool) -> Result<Option<Response>, Failure> {
    let Some((address, name)) = path.split_once('/') else { return Ok(None) };
    let decoded = |part| percent_decode_str(part).decode_utf8().ok();
    let (Some(address), Some(name)) = (decoded(address), decoded(name)) else {
        return Ok(None);
    };
    let Some(project) = server.project_at(&address).await? else { return Ok(None) };
    let key = format!("stills/{}/{name}", project.id.key());
    let bytes = reading(|| {
        let Some(mut file) = server.files.read(&key)? else {
            return Ok(None);
        };
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        std::io::Result::Ok(Some(bytes))
    })?;
    let kept = HeaderValue::from_static(aula_cdn::cache_control(&name, private));
    let headers = [
        (header::CONTENT_TYPE, HeaderValue::from_static("image/png")),
        (header::CACHE_CONTROL, kept),
    ];
    Ok(bytes.map(|bytes| (headers, bytes).into_response()))
}
