//! The web app: its pages and its actions. `aula-cloud-contract` declares the
//! pages and the actions, and the browser renders them.
//!
//! Each page reads git and the database again. The files of the builds never change, and the server keeps them
//! (`memory.rs`). A page first reads the site file of a build ([`view::Passed`]), and then what the videos say, only of those
//! that it needs.

pub mod actions;
pub mod activity;
pub mod changes;
pub mod code;
pub mod downloads;
pub mod drafts;
pub mod history;
pub mod install_admin_panel;
pub mod install_settings;
pub mod issues;
mod listed;
pub mod narration;
pub mod orgs;
pub mod people;
pub mod person_settings;
pub mod projects;
pub mod run_log;
pub mod runs;
#[cfg(test)]
pub mod tests;
pub mod video;
pub mod view;

use std::sync::Arc;

use aula_cloud_contract::{ErrorProps, LOGIN, PageHead, TopBarData, WelcomeProps};
use aula_cloud_store::orgs::Org;
use aula_contract::NarrationLanguage;
use aula_inertia::{App, Fault, Params, Reply, away, failure, page_here};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use html_escape::encode_double_quoted_attribute;
use serde::Deserialize;
use url::{Url, form_urlencoded};

use self::video::bar_of_error;
use self::view::{View, bar_below_projects, bar_of_no_member, page_head, root};
use crate::answer::Failure;
use crate::mcp;
use crate::media::UNLISTED;
use crate::person_settings::{language_of, language_of_browser};
use crate::server::Server;
use crate::sign_in::{Person, Renewed};

/// The state of the handlers.
#[derive(Clone)]
pub struct WebApp {
    pub server: Arc<Server>,
    /// The MCP server.
    pub tools: mcp::Service,
}

/// Who asks for a page that a stranger can open. `T` is what the guard found for the stranger.
pub enum Visitor<T = ()> {
    Stranger(Stranger, T),
    Person(View),
}

/// Who asks for a page of an organization, and is not a member of it.
pub struct Stranger {
    pub org: Org,
    /// The person who signed in, if someone did. They get what a person with no sign-in gets.
    pub person: Option<Person>,
    /// The language of the texts of their pages.
    pub language: NarrationLanguage,
}

impl Stranger {
    /// The top bar of a page of the organization.
    pub fn bar(&self, server: &Server) -> TopBarData {
        bar_of_no_member(server, self.person.as_ref(), self.language)
    }
}

impl WebApp {
    /// Who signed in with the browser of a request.
    pub async fn person(&self, request: &aula_inertia::Request) -> Result<Option<Person>, Reply> {
        match self.server.person(&request.headers).await? {
            Renewed::Signed(person) => Ok(Some(person)),
            Renewed::Ended => Ok(None),
            Renewed::Unavailable => {
                let why = self.server.try_again().to_string();
                Err(failure(StatusCode::SERVICE_UNAVAILABLE, why))
            }
        }
    }

    /// Who asks for a path with `{org}`. A handler does not call it: it gets what the guard (`routes.rs`) gives. `Err`: there
    /// is no such organization, and this is the person who signed in, if someone did.
    pub async fn visitor(
        &self,
        request: &aula_inertia::Request,
        params: &Params,
    ) -> Result<Result<Visitor, Option<Person>>, Reply> {
        let person = self.person(request).await?;
        let org = self.server.store.org(params.get("org").unwrap_or_default()).await?;
        let Some(org) = org else {
            return Ok(Err(person));
        };
        if let Some(person) = &person
            && let Some(member) = self.server.member(&org, person).await?
        {
            return Ok(Ok(Visitor::Person(View::new(&self.server, member))));
        }
        let language = language_of(person.as_ref(), &request.headers);
        Ok(Ok(Visitor::Stranger(Stranger { org, person, language }, ())))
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
}

/// The answer of a page that is closed for the person: the same when there is nothing at the path. With no sign-in, the
/// browser signs in and comes back.
pub fn closed(person: Option<&Person>, request: &aula_inertia::Request) -> Reply {
    match person {
        Some(_) => view::missing("not found"),
        None => away(sign_in_href(request), HeaderMap::new()),
    }
}

/// The home page of an organization that shows nothing to a stranger: the same when there is no such organization.
pub fn closed_home(person: Option<&Person>, request: &aula_inertia::Request) -> Reply {
    match person {
        Some(_) => view::missing("not found"),
        None => welcome(request),
    }
}

/// The link of the sign-in, and then of the page of `request`.
fn sign_in_href(request: &aula_inertia::Request) -> String {
    let mut query = form_urlencoded::Serializer::new(String::new());
    let query = query.append_pair("next", &request.page()).finish();
    format!("{}?{query}", LOGIN.href(&()))
}

/// The page that says what aula-cloud is, with the button to sign in.
pub fn welcome(request: &aula_inertia::Request) -> Reply {
    let language = language_of_browser(&request.headers);
    let props = WelcomeProps { sign_in: sign_in_href(request), language };
    page_here(request, &props, HeaderMap::from_iter([UNLISTED]))
}

impl App for WebApp {
    type Error = ErrorProps;

    fn version(&self) -> &str {
        &self.server.web_app.version
    }

    fn url(&self) -> &Url {
        &self.server.config.app_url.root
    }

    fn document(&self, page: &str) -> String {
        /// The part of the page that is in its HTML.
        #[derive(Deserialize)]
        struct Shown {
            props: Props,
        }
        #[derive(Deserialize)]
        struct Props {
            head: Option<PageHead>,
            bar: Option<Bar>,
            language: Option<NarrationLanguage>,
        }
        #[derive(Deserialize)]
        struct Bar {
            language: NarrationLanguage,
        }
        let shown = serde_json::from_str::<Shown>(page).ok().map(|shown| shown.props);
        let (head, language) = shown.map_or((None, None), |Props { head, bar, language }| {
            (head, bar.map(|bar| bar.language).or(language))
        });
        let language = language.unwrap_or(NarrationLanguage::En).tag();
        let document = self.server.web_app.document.replace("<!--language-->", language);
        document.replace("<!--head-->", &html_head(head)).replace("<!--page-->", page)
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
        // The page of an error is also for a stranger, and for a person whom the server cannot read.
        let person = self.person(request).await.ok().flatten();
        let mut member = None;
        if let Some(person) = &person {
            let address = request.url.path().split('/').nth(1).unwrap_or_default();
            if let Ok(Some(org)) = self.server.store.org(address).await {
                member = self.server.member(&org, person).await.ok().flatten();
            }
        }
        let bar = match member {
            Some(member) => {
                let view = View::new(&self.server, member);
                let bar = bar_of_error(&view, request.url.path()).await.ok().flatten();
                bar.unwrap_or_else(|| bar_below_projects(&self.server, &view.member))
            }
            None => {
                let language = language_of(person.as_ref(), &request.headers);
                bar_of_no_member(&self.server, person.as_ref(), language)
            }
        };
        // The page has a link to `/` too.
        let back = request.sender().filter(|page| *page != root());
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
    let title =
        format!("<title data-inertia=\"\">{}</title>", encode_double_quoted_attribute(title));
    let Some(description) = description else { return title };
    let description = encode_double_quoted_attribute(description);
    format!(
        "{title}\n<meta name=\"description\" content=\"{description}\" data-inertia=\"description\">"
    )
}
