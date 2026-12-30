//! The server half of [Inertia](https://inertiajs.com) for axum: the typed declaration of the pages
//! and the actions of a web app, and the protocol that the client of `packages/aula-cloud-client/src/inertia/` speaks.
//!
//! It is our own because the Inertia crates of crates.io (`axum-inertia` and `inertia-axum`, for
//! example) have no typed pages and actions, and their page JSON is not the one of our client.
//!
//! | Request | Answer |
//! | --- | --- |
//! | The first load of a page | The HTML document, with the page as JSON in it |
//! | A visit (`X-Inertia: true`) | The page as JSON. A partial reload gets only the props that it asks for. A prop that the client keeps (`Props::once`) is not in the answer. |
//! | A visit to a page from a tab of another version | 409 and `X-Inertia-Location`: the tab loads the URL again, and the handler does not run |
//! | An action | The check of the origin and of the body, then the reply of its handler |
//! | A page or an action that fails | The error page for a visit, text for another request |
//! | An endpoint: a path that is no page and no action | The HTTP answer of its handler |
//! | A method that the path does not have | 405 |
//!
//! Each page has the version of the server, also an error page and the page of an action. The client must compare it with
//! its own version, and load the URL of the page in full when they differ: an action of an old tab runs, and an error page
//! comes before the 409.
//!
//! # A web app
//!
//! ```
//! use aula_cloud_contract::inertia::{
//!     Action, App, Fault, Inertia, Let, Lets, Page, Params, Props, Reply, Request, action_handler, failure,
//!     page_handler, redirect,
//! };
//! use axum::http::StatusCode;
//! use serde::{Deserialize, Serialize};
//! use url::Url;
//!
//! // The declaration: the types of the path, of the query, of the props and of the body, and who can ask.
//! #[derive(Deserialize, Serialize)]
//! struct DraftPath { project: String, branch: String }
//! #[derive(Deserialize, Serialize)]
//! struct DraftQuery { view: Option<String> }
//! #[derive(Serialize)]
//! struct DraftProps { branch: String, view: String }
//! impl Props for DraftProps { const COMPONENT: &str = "Draft"; }
//! #[derive(Deserialize)]
//! struct Close { project: String, branch: String }
//! #[derive(Serialize)]
//! struct ErrorProps { status: u16, message: String }
//! impl Props for ErrorProps { const COMPONENT: &str = "Error"; }
//! struct Person;
//!
//! const DRAFT: Page<DraftPath, DraftQuery, DraftProps, Person> =
//!     Page::new("/projects/{project}/drafts/{...branch}", Person);
//! const CLOSE: Action<(), Close, Person> = Action::new("/actions/draft/close", Person);
//!
//! // The state of the server. Each handler gets a clone of it.
//! #[derive(Clone)]
//! struct Server { url: Url }
//!
//! impl App for Server {
//!     type Error = ErrorProps;
//!     fn version(&self) -> &str { "1.0.0" }
//!     fn url(&self) -> &Url { &self.url }
//!     fn document(&self, page: &str) -> String { format!("<html>{page}</html>") }
//!     fn fault(&self, fault: Fault) -> (StatusCode, String) {
//!         eprintln!("{fault}");
//!         (StatusCode::INTERNAL_SERVER_ERROR, "the server failed".to_owned())
//!     }
//!     async fn error(&self, _request: &Request, status: StatusCode, message: String) -> ErrorProps {
//!         ErrorProps { status: status.as_u16(), message }
//!     }
//! }
//!
//! // The guard: the handler of a `Person` gets the name.
//! impl Lets<Person> for Server {
//!     type Asker = String;
//!     async fn let_in(&self, _: &Person, request: &Request, _: &Params) -> Result<Let<String>, Reply> {
//!         let name = request.headers.get("x-name").and_then(|name| name.to_str().ok());
//!         let name = name.ok_or_else(|| failure(StatusCode::UNAUTHORIZED, "sign in"))?;
//!         Ok(Let::new(name.to_owned()))
//!     }
//! }
//!
//! // The handlers. `Err` is a reply that ends the handler, or an error of Rust (`?`).
//! async fn draft(_: Server, _: String, _: Request, path: DraftPath, query: DraftQuery) -> Result<DraftProps, Reply> {
//!     Ok(DraftProps { branch: path.branch, view: query.view.unwrap_or("changes".into()) })
//! }
//! async fn close(_: Server, _: String, _: Request, body: Close) -> Result<Reply, Reply> {
//!     let path = DraftPath { project: body.project, branch: body.branch };
//!     Ok(redirect(DRAFT.href(&path, &DraftQuery { view: None })))
//! }
//!
//! let inertia = Inertia::new().page(DRAFT, page_handler(draft)).action(CLOSE, action_handler(close));
//! ```
//!
//! For each HTTP request, call `Inertia::fetch`. For a path of none of the rows it gives `None`: the server has its own
//! answer. An endpoint that shows a page of the web app, or a `failure`, gives the
//! reply to `answer`.
//!
//! # A table of the routes
//!
//! An app with many paths writes them in one table with `routes!`. It makes these constants, the struct of the handlers
//! (a missing handler is an error of the compiler) and the declaration of the client. Its rows also say who can keep an
//! answer.
//!
//! # Who can ask
//!
//! Each page, action and endpoint has a value `W` that says who can ask. The guard is `Lets<W>`: it runs before the
//! handler, and the handler gets what it gives (`Lets::Asker`). A guard can also give the main value of a parameter,
//! for a thing with more than one name: a page then redirects to its link with this value.
//!
//! # The types
//!
//! | Type | Fields |
//! | --- | --- |
//! | A path, a query | A struct with fields of text and numbers, enums of texts, and an `Option` of them in a query |
//! | A body | Each type that serde reads from JSON |
//! | The props | Each type that serde writes as JSON |
//!
//! - A path parameter `{name}` is one segment. A rest parameter `{...name}` is the rest of the path, and only at
//!   the end. The parameters are the fields of the type of the path: `Inertia::page` checks it.
//! - A page with no parameters or no query has the type `()` for it.
//! - A body that has no fields is a struct with no fields.
//! - A path with a value of the wrong type is another path. A query or a body with one gets 400, with the text of serde.
//! - A name of a query that is no field of its type does not count.
//!
//! # The tests
//!
//! `tests/requests.json` has requests and their answers. `tests/protocol.rs` sends the requests.

mod page;
mod path;
mod reply;
mod routes;
mod server;
mod texts;

pub use axum::http::Method;
pub use page::{Once, Props};
pub use path::{Action, Endpoint, Page, Params};
pub use reply::{Fault, Reply, away, failure, fault, page_again, page_here, redirect};
pub use routes::{ANY, Cache, Kind, Needs, NeedsNothing, Route, UNLIMITED, needs, needs_nothing};
pub use server::{
    ActionHandler, App, EndpointHandler, Inertia, Let, Lets, PageHandler, Request, action_handler,
    answer, endpoint_handler, page_handler,
};
