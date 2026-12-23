//! The web app: its pages, its actions, and the pictures of its videos. `aula-cloud-contract` declares the
//! pages and the actions, and the browser renders them.
//!
//! Each page reads git, the database and the stored files again: nothing is kept between two requests.

mod actions;
mod builds;
pub mod changes;
mod code;
pub mod drafts;
mod history;
mod playlist;
mod projects;
#[cfg(test)]
pub mod tests;
mod video;
pub mod view;

use std::io::Read as _;
use std::sync::{Arc, LazyLock};

use aula_cloud_contract::{Actions, ErrorProps, Pages, web_app};
use aula_inertia::{App, Fault, Inertia, Reply, action_handler, away, failure, page_handler};
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use url::Url;

use self::view::{View, reading};
use crate::answer::{Failure, text};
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
        match self.server.person(&request.headers).await? {
            Renewed::Signed(person) => Ok(person),
            Renewed::Unavailable => {
                let reason = self.server.try_again().to_string();
                Err(failure(StatusCode::SERVICE_UNAVAILABLE, reason))
            }
            Renewed::Ended => {
                let next = utf8_percent_encode(&request.path(), COMPONENT).to_string();
                Err(away(format!("/login?next={next}"), HeaderMap::new()))
            }
        }
    }
}

/// The pages and the actions, each with its handler.
pub static PAGES: LazyLock<Inertia<WebApp>> = LazyLock::new(|| {
    let pages = Pages {
        VIDEOS: page_handler(projects::videos),
        REPOSITORY: page_handler(projects::repository),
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
        REPOSITORY_BUILDS: page_handler(builds::repository_builds),
        REPOSITORY_DEPLOYMENTS: page_handler(builds::repository_deployments),
        BUILDS: page_handler(builds::builds),
        DEPLOYMENTS: page_handler(builds::deployments),
        BUILD: page_handler(builds::build),
        VIDEO: page_handler(video::video),
    };
    let actions = Actions {
        CREATE_PROJECT: action_handler(actions::create),
        RENAME_PROJECT: action_handler(actions::rename),
        ARCHIVE_PROJECT: action_handler(actions::archive),
        RENAME_DRAFT: action_handler(actions::rename_draft),
        CLOSE_DRAFT: action_handler(actions::close),
        PUBLISH_DRAFT: action_handler(actions::publish),
        SHOW_COMMITS: action_handler(actions::show_commits),
        SHOW_WARNINGS: action_handler(actions::show_warnings),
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
        self.person(request).await.map(|_| ())
    }

    async fn error(
        &self,
        request: &aula_inertia::Request,
        status: StatusCode,
        message: String,
    ) -> Result<ErrorProps, Fault> {
        // The page of an error is also for a person whom the guard did not let in.
        let person = match self.server.person(&request.headers).await {
            Ok(Renewed::Signed(person)) => Some(person),
            _ => None,
        };
        let view = View::with(self, person).await.map_err(|failure| failure.0)?;
        Ok(ErrorProps { bar: view.bar_of_project(), status: status.as_u16(), message })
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
    // A link of an archived project is gone for everyone, also with no sign-in.
    if let Some(repository) = linked(path)
        && app.server.archived().await?.contains(&repository)
    {
        let gone = format!("the project {repository} is archived");
        let reply = failure(StatusCode::NOT_FOUND, gone);
        return Ok(PAGES.reply(&app, &request, reply).await?);
    }
    if let Some(answer) = PAGES.fetch(&app, &request, body).await? {
        return Ok(answer);
    }
    if !in_web_app(path) {
        return Ok(text(StatusCode::NOT_FOUND, "not found"));
    }
    if let Err(reply) = app.guard(&request).await {
        return Ok(PAGES.reply(&app, &request, reply).await?);
    }
    if let Some(picture) = path.strip_prefix("/stills/") {
        if request.method != Method::GET && request.method != Method::HEAD {
            return Ok(StatusCode::METHOD_NOT_ALLOWED.into_response());
        }
        if let Some(answer) = still(&app.server, picture)? {
            return Ok(answer);
        }
    }
    let reply = failure(StatusCode::NOT_FOUND, "not found");
    Ok(PAGES.reply(&app, &request, reply).await?)
}

/// Whether `path` is in the web app: a page, an action or a picture, also one that does not exist.
fn in_web_app(path: &str) -> bool {
    const PREFIXES: [&str; 6] =
        ["/projects/", "/builds", "/deployments", "/r/", "/actions/", "/stills/"];
    path == "/" || path == "/projects" || PREFIXES.iter().any(|prefix| path.starts_with(prefix))
}

/// The repository of the path of a video link. The page of the link decodes its whole path
/// (`/r/finance%2Fvideo/`), so this does too.
fn linked(path: &str) -> Option<String> {
    let path = percent_decode_str(path.strip_prefix("/r/")?).decode_utf8().ok()?;
    Some(path.split_once('/')?.0.to_owned())
}

/// The picture of a video: `<repository>/<name>`. Its name has a hash of its bytes.
fn still(server: &Server, path: &str) -> Result<Option<Response>, Failure> {
    let Some((repository, name)) = path.split_once('/') else { return Ok(None) };
    let decoded = |part| percent_decode_str(part).decode_utf8().ok();
    let (Some(repository), Some(name)) = (decoded(repository), decoded(name)) else {
        return Ok(None);
    };
    let bytes = reading(|| {
        let Some(mut file) = server.files.read(&format!("stills/{repository}/{name}"))? else {
            return Ok(None);
        };
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        std::io::Result::Ok(Some(bytes))
    })?;
    let kept = HeaderValue::from_static(aula_cdn::cache_control(&name, true));
    let headers = [
        (header::CONTENT_TYPE, HeaderValue::from_static("image/png")),
        (header::CACHE_CONTROL, kept),
    ];
    Ok(bytes.map(|bytes| (headers, bytes).into_response()))
}
