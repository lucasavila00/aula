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
mod projects;
#[cfg(test)]
mod tests;
mod video;
pub mod view;

use std::io::Read as _;
use std::sync::{Arc, LazyLock};

use aula_cloud_contract::ErrorProps;
use aula_inertia::{App, Fault, Inertia, Reply, away, failure};
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use url::Url;

use self::view::{View, reading};
use crate::answer::{Failure, text};
use crate::server::Server;
use crate::session;

/// The state of the handlers of the pages.
#[derive(Clone)]
pub struct WebApp {
    pub server: Arc<Server>,
}

/// The pages and the actions, each with its handler.
pub static PAGES: LazyLock<Inertia<WebApp>> = LazyLock::new(|| {
    Inertia::new()
        .page(aula_cloud_contract::VIDEOS, projects::videos)
        .page(aula_cloud_contract::REPOSITORY, projects::repository)
        .page(aula_cloud_contract::DRAFTS, drafts::drafts)
        .page(aula_cloud_contract::DRAFT, drafts::draft)
        .page(aula_cloud_contract::DRAFT_VIDEO, drafts::video)
        .page(aula_cloud_contract::COMMITS, drafts::commits)
        .page(aula_cloud_contract::COMMIT, drafts::commit)
        .page(aula_cloud_contract::HISTORY, history::history)
        .page(aula_cloud_contract::VERSION, history::version)
        .page(aula_cloud_contract::VERSION_VIDEO, history::video)
        .page(aula_cloud_contract::TREE_ROOT, code::root)
        .page(aula_cloud_contract::TREE, code::folder)
        .page(aula_cloud_contract::BLOB, code::file)
        .page(aula_cloud_contract::REPOSITORY_BUILDS, builds::repository_builds)
        .page(aula_cloud_contract::REPOSITORY_DEPLOYMENTS, builds::repository_deployments)
        .page(aula_cloud_contract::BUILDS, builds::builds)
        .page(aula_cloud_contract::DEPLOYMENTS, builds::deployments)
        .page(aula_cloud_contract::BUILD, builds::build)
        .page(aula_cloud_contract::VIDEO, video::video)
        .action(aula_cloud_contract::CREATE_PROJECT, actions::create)
        .action(aula_cloud_contract::RENAME_PROJECT, actions::rename)
        .action(aula_cloud_contract::ARCHIVE_PROJECT, actions::archive)
        .action(aula_cloud_contract::RENAME_DRAFT, actions::rename_draft)
        .action(aula_cloud_contract::CLOSE_DRAFT, actions::close)
        .action(aula_cloud_contract::PUBLISH_DRAFT, actions::publish)
        .action(aula_cloud_contract::RETRY_BUILD, actions::retry)
        .action(aula_cloud_contract::SET_CODE_MODE, actions::code_mode)
        .action(aula_cloud_contract::SIGN_OUT, session::sign_out)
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

    /// With no session, the browser signs in and comes back.
    async fn guard(&self, request: &aula_inertia::Request) -> Result<(), Reply> {
        if self.server.person(&request.headers).await?.is_some() {
            return Ok(());
        }
        let next = utf8_percent_encode(&request.path(), COMPONENT).to_string();
        Err(away(format!("/login?next={next}"), HeaderMap::new()))
    }

    async fn error(
        &self,
        request: &aula_inertia::Request,
        status: StatusCode,
        message: String,
    ) -> Result<ErrorProps, Fault> {
        let view = View::of(self, request).await.map_err(|failure| failure.0)?;
        Ok(ErrorProps { bar: view.bar_of_error(), status: status.as_u16(), message })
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
    // A link of an archived project is gone for everyone, also with no session.
    if let Some(repository) = linked(path)
        && app.server.archived().await?.contains(&repository)
    {
        let gone = format!("the repository {repository} is archived");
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
