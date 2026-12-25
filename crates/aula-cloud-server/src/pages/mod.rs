//! The web app: its pages, its actions, and the pictures of its videos. `aula-cloud-contract` declares the
//! pages and the actions, and the browser renders them.
//!
//! Each page reads git, the database and the stored files again: nothing is kept between two requests.
//! In one request, a page finds a build one time ([`view::Passed`], and [`Said`](crate::stored::Said) when it needs
//! what the videos say) and passes these values on.

pub mod actions;
pub mod activity;
pub mod build_log;
pub mod builds;
pub mod changes;
pub mod code;
pub mod drafts;
pub mod history;
mod listed;
pub mod people;
pub mod playlist;
pub mod projects;
#[cfg(test)]
pub mod tests;
pub mod video;
pub mod view;
pub mod watch;

use std::io::Read as _;
use std::sync::Arc;

use aula_cloud_contract::{ErrorProps, LOGIN, PageHead, StillPath};
use aula_inertia::{App, Fault, Reply, away, failure};
use aula_site::escape_html;
use axum::Router;
use axum::extract::Request;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use serde::Deserialize;
use url::Url;

use self::view::{Project, View, bar_below_projects, bar_of_stranger, head, home, reading};
use crate::answer::Failure;
use crate::mcp;
use crate::server::Server;
use crate::sign_in::Renewed;

/// The state of the handlers.
#[derive(Clone)]
pub struct WebApp {
    pub server: Arc<Server>,
    /// The git server of the projects.
    pub git: Router,
    /// The MCP server.
    pub tools: mcp::Service,
}

/// Who asks for a page that a person with no sign-in can open. `T` is what the guard found for the stranger.
pub enum Visitor<T = ()> {
    Stranger(T),
    Person(View),
}

impl WebApp {
    /// The view of the person who asks. With no sign-in, the browser signs in and comes back: the answer does not say
    /// what is there.
    pub async fn view(&self, request: &aula_inertia::Request) -> Result<View, Reply> {
        self.visitor(request).await?.ok_or_else(|| self.sign_in(request))
    }

    /// The view of the person who asks, or `None` for a stranger. A handler does not call it: it gets what the guard
    /// (`routes.rs`) gives.
    pub async fn visitor(&self, request: &aula_inertia::Request) -> Result<Option<View>, Reply> {
        match self.server.person(&request.headers).await? {
            Renewed::Signed(person) => Ok(Some(View { server: self.server.clone(), person })),
            Renewed::Unavailable => {
                let reason = self.server.try_again().to_string();
                Err(failure(StatusCode::SERVICE_UNAVAILABLE, reason))
            }
            Renewed::Ended => Ok(None),
        }
    }

    /// The sign-in, and then the page of `request`.
    pub fn sign_in(&self, request: &aula_inertia::Request) -> Reply {
        let next = utf8_percent_encode(&back_of(self, request), COMPONENT).to_string();
        away(format!("{}?next={next}", LOGIN.href(&())), HeaderMap::new())
    }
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
    page.map_or_else(home, |page| {
        page[url::Position::BeforePath..url::Position::AfterQuery].to_owned()
    })
}

impl App for WebApp {
    type Error = ErrorProps;

    fn version(&self) -> &str {
        &self.server.web_app.version
    }

    fn url(&self) -> &Url {
        &self.server.settings.app.root
    }

    fn document(&self, page: &str) -> String {
        /// The part of the page that is in the head of its HTML.
        #[derive(Deserialize)]
        struct Shown {
            props: Props,
        }
        #[derive(Deserialize)]
        struct Props {
            head: Option<PageHead>,
        }
        let shown = serde_json::from_str::<Shown>(page).ok();
        let head = html_head(shown.and_then(|shown| shown.props.head));
        self.server.web_app.document.replace("<!--head-->", &head).replace("<!--page-->", page)
    }

    async fn error(
        &self,
        request: &aula_inertia::Request,
        status: StatusCode,
        message: String,
    ) -> Result<ErrorProps, Fault> {
        // The page of an error is also for a stranger, and for a person whom the guard did not let in.
        let bar = match self.server.person(&request.headers).await {
            Ok(Renewed::Signed(person)) => bar_below_projects(&self.server, &person),
            _ => bar_of_stranger(&self.server),
        };
        Ok(ErrorProps {
            bar,
            head: head(&[&format!("Error {}", status.as_u16())]),
            status: status.as_u16(),
            message,
        })
    }
}

/// The title and the description in the HTML of a page. The page then keeps them right: `data-inertia` names them
/// for the client (`packages/aula-cloud-client/src/page-head.tsx`).
fn html_head(head: Option<PageHead>) -> String {
    let (title, description) = match &head {
        Some(head) => (head.title.as_str(), head.description.as_deref()),
        None => ("aula-cloud", None),
    };
    let title = format!("<title data-inertia=\"\">{}</title>", escape_html(title));
    let Some(description) = description else { return title };
    let description = escape_html(description);
    format!(
        "{title}\n<meta name=\"description\" content=\"{description}\" data-inertia=\"description\">"
    )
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

/// The picture of a video. Its name has a hash of its bytes.
pub async fn still(
    app: WebApp,
    visitor: Visitor<Project>,
    request: Request,
    StillPath { address, name }: StillPath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    let request = aula_inertia::Request::new(&app, &parts);
    let missing = failure(StatusCode::NOT_FOUND, "not found");
    let project = match visitor {
        Visitor::Person(view) => {
            let project = app.server.readable(&address, view.person.in_web_app()).await?;
            project.ok().map(|project| project.id)
        }
        Visitor::Stranger(project) => {
            // Only a picture of the published version of now: a draft has pictures too.
            let published = app.server.published(&project).await?;
            let shown = published.is_some_and(|published| {
                let mut videos = published.site.videos.iter();
                videos.any(|video| video.thumbnail.as_deref() == Some(&*name))
            });
            shown.then_some(project.id)
        }
    };
    let Some(project) = project else {
        return Ok(aula_inertia::answer(&app, &request, missing).await?);
    };
    let key = format!("stills/{}/{name}", project.key());
    let bytes = reading(|| {
        let Some(mut file) = app.server.files.read(&key)? else {
            return Ok(None);
        };
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        std::io::Result::Ok(Some(bytes))
    })?;
    let Some(bytes) = bytes else {
        return Ok(aula_inertia::answer(&app, &request, missing).await?);
    };
    let kept = HeaderValue::from_static(aula_cdn::cache_control(&name, true));
    let headers = [
        (header::CONTENT_TYPE, HeaderValue::from_static("image/png")),
        (header::CACHE_CONTROL, kept),
    ];
    Ok((headers, bytes).into_response())
}
