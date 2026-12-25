//! The server half of [Inertia](https://inertiajs.com) for axum: the typed declaration of the pages
//! and the actions of a web app, and the protocol that the client of `packages/aula-inertia` speaks.
//!
//! It is our own because the Inertia crates of crates.io (`axum-inertia` and `inertia-axum`, for
//! example) have no typed pages and actions, and their page JSON is not the one of our client.
//!
//! | Request | Answer |
//! | --- | --- |
//! | The first load of a page | The HTML document, with the page as JSON in it |
//! | A visit (`X-Inertia: true`) | The page as JSON. A partial reload gets only the props that it asks for. |
//! | A visit from a tab of another version | 409 and `X-Inertia-Location`: the tab loads the URL again |
//! | An action | The check of the origin and of the body, then the reply of its handler |
//! | A page or an action that fails | The error page for a visit, text for another request |
//!
//! # A web app
//!
//! ```
//! use aula_inertia::{Action, App, Fault, Inertia, Page, Props, Reply, Request, redirect};
//! use axum::http::StatusCode;
//! use serde::{Deserialize, Serialize};
//! use url::Url;
//!
//! // The declaration: the types of the path, of the query, of the props and of the body.
//! #[derive(Deserialize, Serialize)]
//! struct DraftPath { repository: String, branch: String }
//! #[derive(Deserialize, Serialize)]
//! struct DraftQuery { view: Option<String> }
//! #[derive(Serialize)]
//! struct DraftProps { branch: String, view: String }
//! impl Props for DraftProps { const COMPONENT: &str = "Draft"; }
//! #[derive(Deserialize)]
//! struct Close { repository: String, branch: String }
//! #[derive(Serialize)]
//! struct ErrorProps { status: u16, message: String }
//! impl Props for ErrorProps { const COMPONENT: &str = "Error"; }
//!
//! const DRAFT: Page<DraftPath, DraftQuery, DraftProps> = Page::new("/projects/{repository}/drafts/{...branch}");
//! const CLOSE: Action<Close> = Action::new("/actions/draft/close");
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
//!     async fn guard(&self, _request: &Request) -> Result<(), Reply> { Ok(()) }
//!     fn fault(&self, fault: Fault) -> (StatusCode, String) {
//!         eprintln!("{fault}");
//!         (StatusCode::INTERNAL_SERVER_ERROR, "the server failed".to_owned())
//!     }
//!     async fn error(&self, _request: &Request, status: StatusCode, message: String) -> ErrorProps {
//!         ErrorProps { status: status.as_u16(), message }
//!     }
//! }
//!
//! // The handlers. `Err` is a reply that ends the handler, or an error of Rust (`?`).
//! async fn draft(_: Server, _: Request, path: DraftPath, query: DraftQuery) -> Result<DraftProps, Reply> {
//!     Ok(DraftProps { branch: path.branch, view: query.view.unwrap_or("changes".into()) })
//! }
//! async fn close(_: Server, _: Request, body: Close) -> Result<Reply, Reply> {
//!     let path = DraftPath { repository: body.repository, branch: body.branch };
//!     Ok(redirect(DRAFT.href(&path, &DraftQuery { view: None })))
//! }
//!
//! let inertia = Inertia::new().page(DRAFT, draft).action(CLOSE, close);
//! ```
//!
//! For each HTTP request, make a `Request` and call `Inertia::fetch`. It gives `None` for a path
//! that is no page and no action. `Inertia::reply` answers these requests: with `failure`, or with `page_here`
//! for a page that has no path in the declaration.
//!
//! A declaration with many pages can have its handlers in a struct: a `PageHandler` for each page and an
//! `ActionHandler` for each action. The functions `page_handler` and `action_handler` make them. A missing
//! handler is then an error of the compiler.
//!
//! # The types
//!
//! | Type | Fields |
//! | --- | --- |
//! | A path, a query, a body | `String`, `f64`, `bool`, an enum of texts, and an `Option` of them |
//! | The props | Each type that serde writes as JSON |
//!
//! - A path parameter `{name}` is one segment. A rest parameter `{...name}` is the rest of the path, and
//!   only at the end. The parameters are the fields of the type of the path: `Inertia::page` checks it.
//! - A page with no parameters or no query has the type `()` for it.
//! - A body that has no fields is a struct with no fields.
//! - A value of the wrong type gets 400, with the text that the Beff parsers give.
//!
//! # The tests
//!
//! `tests/requests.json` has requests and their answers. `tests/protocol.rs` sends the requests.

mod page;
mod path;
mod read;
mod reply;
mod server;

pub use page::Props;
pub use path::{Action, Page};
pub use reply::{Fault, Reply, away, failure, fault, page_again, page_at, page_here, redirect};
pub use server::{ActionHandler, App, Inertia, PageHandler, Request, action_handler, page_handler};
