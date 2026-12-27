//! The web app: its pages and its actions. `aula-cloud-contract` declares the
//! pages and the actions, and the browser renders them.
//!
//! Each page reads git and the database again. The files of the builds never change, and the server keeps them
//! (`memory.rs`). A page first reads the site file of a build ([`view::Passed`]), and then what the videos say, only of those
//! that it needs.

pub mod actions;
pub mod activity;
pub mod build_log;
pub mod builds;
pub mod changes;
pub mod code;
pub mod downloads;
pub mod drafts;
pub mod history;
pub mod issues;
mod listed;
pub mod narration_urls;
pub mod people;
pub mod playlist;
pub mod projects;
#[cfg(test)]
pub mod tests;
pub mod video;
pub mod view;

use std::sync::Arc;

use aula_cloud_contract::{ErrorProps, LOGIN, PageHead};
use aula_inertia::{App, Fault, Reply, away, failure};
use aula_site::escape_html;
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use serde::Deserialize;
use url::{Url, form_urlencoded};

use self::view::{View, bar_below_projects, bar_of_stranger, page_head};
use crate::answer::Failure;
use crate::mcp;
use crate::server::Server;
use crate::sign_in::Renewed;

/// The state of the handlers.
#[derive(Clone)]
pub struct WebApp {
    pub server: Arc<Server>,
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

    /// The answer of an endpoint that shows a page when it has no file.
    pub async fn answer_of(
        &self,
        parts: &Parts,
        found: Result<Response, Reply>,
    ) -> Result<Response, Failure> {
        match found {
            Ok(answer) => Ok(answer),
            Err(reply) => {
                let request = aula_inertia::Request::new(self, parts);
                Ok(aula_inertia::answer(self, &request, reply).await?)
            }
        }
    }

    /// The sign-in, and then the page of `request`.
    pub fn sign_in(&self, request: &aula_inertia::Request) -> Reply {
        let mut query = form_urlencoded::Serializer::new(String::new());
        let query = query.append_pair("next", &request.page()).finish();
        away(format!("{}?{query}", LOGIN.href(&())), HeaderMap::new())
    }
}

impl App for WebApp {
    type Error = ErrorProps;

    fn version(&self) -> &str {
        &self.server.web_app.version
    }

    fn url(&self) -> &Url {
        &self.server.settings.app_url.root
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

    fn fault(&self, fault: Fault) -> (StatusCode, String) {
        Failure(fault).told()
    }

    async fn error(
        &self,
        request: &aula_inertia::Request,
        status: StatusCode,
        message: String,
    ) -> ErrorProps {
        // The page of an error is also for a stranger, for a person whom the guard did not let in, and for a person
        // whom the server cannot read.
        let bar = match self.server.person(&request.headers).await {
            Ok(Renewed::Signed(person)) => bar_below_projects(&self.server, &person),
            _ => bar_of_stranger(&self.server),
        };
        // The bar has the home page.
        let back = request.sender().filter(|page| *page != bar.home);
        let head = page_head(&[&format!("Error {}", status.as_u16())]);
        ErrorProps { bar, head, status: status.as_u16(), message, back }
    }
}

/// The title and the description in the HTML of a page. The page then keeps them right: `data-inertia` names them
/// for the client (`packages/aula-cloud-client/src/document-head.tsx`).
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
