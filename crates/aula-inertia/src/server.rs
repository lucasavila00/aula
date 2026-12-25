//! The protocol: from a request to the answer of its page or its action.

use std::collections::HashMap;
use std::pin::Pin;
use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::FromRequest;
use axum::http::header::{CONTENT_TYPE, HeaderName, LOCATION, ORIGIN, REFERER, VARY};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::de::DeserializeOwned;
use serde_json::Value;
use serde_json::value::RawValue;
use url::{Position, Url};

use crate::page::{Fields, NoFields, PageObject, Props, fields};
use crate::path::{Action, Page, matches, names};
use crate::read::{needed, read_body, read_texts};
use crate::reply::{Fault, Kind, Reply, shown};

const X_INERTIA: HeaderName = HeaderName::from_static("x-inertia");
const X_INERTIA_LOCATION: HeaderName = HeaderName::from_static("x-inertia-location");
const HTML: HeaderValue = HeaderValue::from_static("text/html; charset=utf-8");
const JSON: HeaderValue = HeaderValue::from_static("application/json");
const TEXT: HeaderValue = HeaderValue::from_static("text/plain; charset=utf-8");

/// The state of a server that has a web app. Each handler gets a clone of it.
pub trait App: Clone + Send + Sync + 'static {
    /// The props of the error page.
    type Error: Props;

    /// The version of the web app. A visit from a tab of another version loads the web app again.
    fn version(&self) -> &str;

    /// The URL of the app. Only a page of its origin can post an action.
    fn url(&self) -> &Url;

    /// The HTML of a first load. `page` is the JSON of the page, for a `<script>`: it has no `<`.
    fn document(&self, page: &str) -> String;

    /// Runs before each page and each action. `Err` is the answer of a request that cannot go on.
    fn guard(&self, request: &Request) -> impl Future<Output = Result<(), Reply>> + Send;

    /// The status and the message for an error of Rust that no handler handles. The message is for the person: the app
    /// writes the error to its log here.
    fn fault(&self, fault: Fault) -> (StatusCode, String);

    /// The error page that a visit gets for a [`failure`](crate::failure) and for an error of Rust. It cannot fail: data
    /// that it cannot read is not on the page.
    fn error(
        &self,
        request: &Request,
        status: StatusCode,
        message: String,
    ) -> impl Future<Output = Self::Error> + Send;
}

/// An HTTP request without its body.
#[derive(Clone)]
pub struct Request {
    /// The method.
    pub method: Method,
    /// The URL, on the origin of the app.
    pub url: Url,
    /// The headers.
    pub headers: HeaderMap,
}

impl Request {
    /// The request of `parts` to `app`.
    pub fn new(app: &impl App, parts: &Parts) -> Self {
        let mut url = app.url().clone();
        url.set_path(parts.uri.path());
        url.set_query(parts.uri.query());
        Self { method: parts.method.clone(), url, headers: parts.headers.clone() }
    }

    /// The path and the query.
    #[must_use]
    pub fn path(&self) -> String {
        match self.url.query() {
            None | Some("") => self.url.path().into(),
            Some(query) => format!("{}?{query}", self.url.path()),
        }
    }

    /// The path and the query of the page of the app that sent the request (`Referer`).
    #[must_use]
    pub fn sender(&self) -> Option<String> {
        let page = Url::parse(self.header(REFERER.as_str())?).ok()?;
        (page.origin() == self.url.origin())
            .then(|| page[Position::BeforePath..Position::AfterQuery].to_owned())
    }

    /// The path and the query of the page of the person. An action has no page at its path: its page is the one that
    /// sent it.
    #[must_use]
    pub fn page(&self) -> String {
        if self.method == Method::GET || self.method == Method::HEAD {
            return self.path();
        }
        self.sender().unwrap_or_else(|| "/".to_owned())
    }

    fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name)?.to_str().ok()
    }

    fn is_visit(&self) -> bool {
        self.header("x-inertia") == Some("true")
    }
}

type Answer = Pin<Box<dyn Future<Output = Reply> + Send>>;
/// The handler of a page, with the parameters of its path.
type Run<A> = Box<dyn FnOnce(A, Request) -> Answer + Send>;

/// A page of the web app: gives its handler for a path that matches.
type Shown<A> = Box<dyn Fn(&str) -> Option<Run<A>> + Send + Sync>;

/// The handler of a page of a table of handlers: [`page_handler`] makes it.
pub type PageHandler<A, P, S, T> = Box<
    dyn Fn(A, Request, P, S) -> Pin<Box<dyn Future<Output = Result<T, Reply>> + Send>>
        + Send
        + Sync,
>;

/// The handler of an action of a table of handlers: [`action_handler`] makes it.
pub type ActionHandler<A, B> = Box<
    dyn Fn(A, Request, B) -> Pin<Box<dyn Future<Output = Result<Reply, Reply>> + Send>>
        + Send
        + Sync,
>;

/// The handler of a page, for a table.
pub fn page_handler<A, P, S, T, F, R>(handler: F) -> PageHandler<A, P, S, T>
where
    F: Fn(A, Request, P, S) -> R + Send + Sync + 'static,
    R: Future<Output = Result<T, Reply>> + Send + 'static,
{
    Box::new(move |app, request, params, search| Box::pin(handler(app, request, params, search)))
}

/// The handler of an action, for a table.
pub fn action_handler<A, B, F, R>(handler: F) -> ActionHandler<A, B>
where
    F: Fn(A, Request, B) -> R + Send + Sync + 'static,
    R: Future<Output = Result<Reply, Reply>> + Send + 'static,
{
    Box::new(move |app, request, body| Box::pin(handler(app, request, body)))
}

/// The pages and the actions of a web app, with their handlers.
pub struct Inertia<A> {
    pages: Vec<Shown<A>>,
    actions: HashMap<&'static str, Box<dyn Fn(A, Request, Value) -> Answer + Send + Sync>>,
}

impl<A: App> Default for Inertia<A> {
    fn default() -> Self {
        Self::new()
    }
}

impl<A: App> Inertia<A> {
    /// A web app with no pages and no actions.
    #[must_use]
    pub fn new() -> Self {
        Self { pages: Vec::new(), actions: HashMap::new() }
    }

    /// Adds `page`. When a path matches two pages, the first one counts.
    ///
    /// # Panics
    ///
    /// When the fields of `P` are not the parameters of the path, or when `P` or `S` has a field of a type
    /// that a link cannot have.
    #[must_use]
    pub fn page<P, S, T, F, R>(mut self, page: Page<P, S, T>, handler: F) -> Self
    where
        P: DeserializeOwned + Send + 'static,
        S: DeserializeOwned + Send + 'static,
        T: Props + 'static,
        F: Fn(A, Request, P, S) -> R + Send + Sync + 'static,
        R: Future<Output = Result<T, Reply>> + Send + 'static,
    {
        let path = page.path;
        let (mut fields, mut params) = (needed::<P>(), names(path));
        fields.sort();
        params.sort_unstable();
        assert_eq!(fields, params, "the parameters of {path} are the fields of its type");
        needed::<S>();
        let handler = Arc::new(handler);
        let run = move |pathname: &str| -> Option<Run<A>> {
            let texts =
                matches(path, pathname)?.into_iter().map(|(name, text)| (name.to_owned(), text));
            let params = read_texts::<P>(texts).ok()?;
            let handler = handler.clone();
            Some(Box::new(move |app, request| {
                Box::pin(async move {
                    let search = match read_texts(request.url.query_pairs().into_owned()) {
                        Ok(search) => search,
                        Err(message) => return Reply(Kind::Refused(message)),
                    };
                    let url = request.path();
                    handler(app, request, params, search)
                        .await
                        .map_or_else(|reply| reply, |props| shown(&props, url))
                })
            }))
        };
        self.pages.push(Box::new(run));
        self
    }

    /// Adds `action`.
    ///
    /// # Panics
    ///
    /// When `B` has a field of a type that a body cannot have.
    #[must_use]
    pub fn action<B, F, R>(mut self, action: Action<B>, handler: F) -> Self
    where
        B: DeserializeOwned + Send + 'static,
        F: Fn(A, Request, B) -> R + Send + Sync + 'static,
        R: Future<Output = Result<Reply, Reply>> + Send + 'static,
    {
        needed::<B>();
        let run = move |app, request, body: Value| -> Answer {
            match read_body(&body) {
                Ok(body) => {
                    let reply = handler(app, request, body);
                    Box::pin(async move { reply.await.unwrap_or_else(|reply| reply) })
                }
                Err(message) => Box::pin(async { Reply(Kind::Refused(message)) }),
            }
        };
        self.actions.insert(action.path, Box::new(run));
        self
    }

    /// The answer of the page or the action at the path of `request`, or `None` when it is no path of the
    /// web app.
    ///
    /// # Errors
    ///
    /// An answer that cannot be written: a header or the JSON of a page.
    pub async fn fetch(
        &self,
        app: &A,
        request: &Request,
        body: Body,
    ) -> Result<Option<Response>, Fault> {
        let pathname = request.url.path();
        let reply = if let Some(action) = self.actions.get(pathname) {
            if let Err(reply) = app.guard(request).await {
                return self.reply(app, request, reply).await.map(Some);
            }
            if request.method != Method::POST {
                return Ok(Some(StatusCode::METHOD_NOT_ALLOWED.into_response()));
            }
            if request.header(ORIGIN.as_str()) != Some(&app.url().origin().ascii_serialization()) {
                return Ok(Some(StatusCode::FORBIDDEN.into_response()));
            }
            // axum refuses a body over 2 MB.
            let bytes = match Bytes::from_request(axum::extract::Request::new(body), &()).await {
                Ok(bytes) => bytes,
                Err(refused) => return Ok(Some(refused.into_response())),
            };
            let json: &[u8] = if bytes.is_empty() { b"{}" } else { &bytes };
            match serde_json::from_slice(json) {
                Ok(body) => match action(app.clone(), request.clone(), body).await.0 {
                    Kind::Again { href, errors } => self.again(app, request, &href, errors).await,
                    reply => Reply(reply),
                },
                Err(error) => Reply(Kind::Refused(error.to_string())),
            }
        } else if let Some(run) = self.pages.iter().find_map(|page| page(pathname)) {
            if let Err(reply) = app.guard(request).await {
                return self.reply(app, request, reply).await.map(Some);
            }
            if request.method != Method::GET && request.method != Method::HEAD {
                return Ok(Some(StatusCode::METHOD_NOT_ALLOWED.into_response()));
            }
            if request.is_visit() && request.header("x-inertia-version") != Some(app.version()) {
                let location = HeaderValue::from_str(request.url.as_str())?;
                return Ok(Some(
                    (StatusCode::CONFLICT, [(X_INERTIA_LOCATION, location)]).into_response(),
                ));
            }
            run(app.clone(), request.clone()).await
        } else {
            return Ok(None);
        };
        self.reply(app, request, reply).await.map(Some)
    }

    /// The page at `href` with `errors`, for the visit `request` of an action.
    async fn again(&self, app: &A, request: &Request, href: &str, errors: Box<RawValue>) -> Reply {
        let url = match app.url().join(href) {
            Ok(url) => url,
            Err(error) => return error.into(),
        };
        let Some(run) = self.pages.iter().find_map(|page| page(url.path())) else {
            return Reply(Kind::Refused(format!("{href} is no page")));
        };
        let request = Request { method: Method::GET, url, headers: request.headers.clone() };
        match run(app.clone(), request).await.0 {
            Kind::Page { component, mut props, url, headers } => {
                props.0.push(("errors".into(), errors));
                Reply(Kind::Page { component, props, url, headers })
            }
            reply => Reply(reply),
        }
    }

    /// The answer of `reply` to `request`: [`failure`](crate::failure) for a path that `fetch` does not
    /// know, or [`page_here`](crate::page_here) for a page that has no path in the declaration.
    ///
    /// # Errors
    ///
    /// An answer that cannot be written: a header or the JSON of a page.
    pub async fn reply(&self, app: &A, request: &Request, reply: Reply) -> Result<Response, Fault> {
        match reply.0 {
            Kind::Redirect(href) => {
                Ok((StatusCode::SEE_OTHER, [(LOCATION, HeaderValue::from_str(&href)?)])
                    .into_response())
            }
            Kind::Away { url, headers } => {
                let (status, name) = if request.is_visit() {
                    (StatusCode::CONFLICT, X_INERTIA_LOCATION)
                } else {
                    (StatusCode::FOUND, LOCATION)
                };
                Ok((status, headers, [(name, HeaderValue::from_str(&url)?)]).into_response())
            }
            Kind::Failure { status, message } => failed(app, request, status, message).await,
            Kind::Fault(fault) => {
                let (status, message) = app.fault(fault);
                failed(app, request, status, message).await
            }
            Kind::Refused(message) => {
                Ok((StatusCode::BAD_REQUEST, [(CONTENT_TYPE, TEXT)], message).into_response())
            }
            // Only an action gives it, and `fetch` makes its page.
            Kind::Again { .. } => Err("only an action shows a page again".into()),
            Kind::Page { component, props, url, headers } => {
                let page = show(app, request, StatusCode::OK, component, props, &url)?;
                Ok((headers, page).into_response())
            }
        }
    }
}

/// The error page for a visit, and text for another request.
async fn failed<A: App>(
    app: &A,
    request: &Request,
    status: StatusCode,
    message: String,
) -> Result<Response, Fault> {
    if !request.is_visit() {
        return Ok((status, [(CONTENT_TYPE, TEXT)], message).into_response());
    }
    let props = fields(&app.error(request, status, message).await)?;
    show(app, request, status, A::Error::COMPONENT, props, &request.page())
}

/// The page as JSON for a visit, and in the HTML document for a first load.
fn show(
    app: &impl App,
    request: &Request,
    status: StatusCode,
    component: &str,
    mut props: Fields,
    url: &str,
) -> Result<Response, Fault> {
    // `errors` is always there, and first.
    let errors = match props.0.iter().position(|(name, _)| name == "errors") {
        Some(at) => props.0.remove(at),
        None => ("errors".into(), RawValue::from_string("{}".into())?),
    };
    props.0.insert(0, errors);
    // A partial reload: Inertia keeps the props that it did not ask for.
    if request.is_visit()
        && request.header("x-inertia-partial-component") == Some(component)
        && let Some(asked) = request.header("x-inertia-partial-data")
    {
        props.0.retain(|(name, _)| name == "errors" || asked.split(',').any(|asked| asked == name));
    }
    let version = app.version();
    let page = PageObject { component, props, url, version, flash: NoFields {}, rescued_props: [] };
    let json = serde_json::to_string(&page)?;
    let vary = (VARY, HeaderValue::from_static("X-Inertia"));
    Ok(if request.is_visit() {
        let headers = [(CONTENT_TYPE, JSON), (X_INERTIA, HeaderValue::from_static("true")), vary];
        (status, headers, json).into_response()
    } else {
        // In JSON, a `<` is only in a string: no text of the props ends the script of the document.
        let json = json.replace('<', r"\u003c");
        (status, [(CONTENT_TYPE, HTML), vary], app.document(&json)).into_response()
    })
}
