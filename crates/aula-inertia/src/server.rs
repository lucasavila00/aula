//! The protocol: from a request to the answer of its page or its action.

use std::fmt::Display;
use std::pin::Pin;
use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{self, FromRequest};
use axum::http::header::{
    ACCEPT, ALLOW, CONTENT_TYPE, HeaderName, LOCATION, ORIGIN, REFERER, VARY,
};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use url::{Position, Url};

use crate::page::{Fields, Once, PageObject, Props, fields};
use crate::path::{Endpoint, Page, PageAction, Params, READ, path_of};
use crate::reply::{Fault, Kind, Reply, away, redirect, shown};
use crate::texts::{fields_of, read_texts};

const X_INERTIA: HeaderName = HeaderName::from_static("x-inertia");
const X_INERTIA_LOCATION: HeaderName = HeaderName::from_static("x-inertia-location");
const HTML: HeaderValue = HeaderValue::from_static("text/html; charset=utf-8");
const JSON: HeaderValue = HeaderValue::from_static("application/json");
const TEXT: HeaderValue = HeaderValue::from_static("text/plain; charset=utf-8");

/// The state of a server that has a web app. Each handler gets a clone of it.
pub trait App: Clone + Send + Sync + 'static {
    /// Why the app refuses a request. Its text is the answer to a request that shows no page.
    type Refusal: Display + Send + 'static;

    /// The props of the error page.
    type Error: Props;

    /// The version of the web app. A visit from a tab of another version loads the web app again.
    fn version(&self) -> &str;

    /// The URL of the app. Only a page of its origin can post an action.
    fn url(&self) -> &Url;

    /// The HTML of a first load. `page` is the JSON of the page, for a `<script>`: it has no `<`.
    fn document(&self, page: &str) -> String;

    /// The status and the refusal for an error of Rust that no handler handles. The app writes the error to its log here.
    fn fault(&self, fault: Fault) -> (StatusCode, Self::Refusal);

    /// The page for a [`failure`](crate::failure) and for an error of Rust. It cannot fail: data that it cannot read is not on
    /// the page.
    fn error(
        &self,
        request: &Request,
        status: StatusCode,
        refusal: Self::Refusal,
    ) -> impl Future<Output = Self::Error> + Send;
}

/// The guard of the pages, the actions and the endpoints that `W` marks. With no `Lets<W>`, they do not compile.
pub trait Lets<W>: App {
    /// Who asks: the handler gets it.
    type Asker: Send;

    /// `Err` is the answer of a request that cannot go on. `params` are those of the path.
    fn let_in(
        &self,
        who: &W,
        request: &Request,
        params: &Params,
    ) -> impl Future<Output = Result<Let<Self::Asker>, Reply<Self::Refusal>>> + Send;
}

/// A request that can go on.
pub struct Let<T> {
    /// Who asks.
    pub asker: T,
    /// A parameter of the path that has a main value, and this value. A page then answers with 303 to its link with the
    /// value. Only a request that the guard let in gets the value.
    pub main: Option<(&'static str, String)>,
    /// More headers of the answer.
    pub headers: HeaderMap,
}

impl<T> Let<T> {
    /// Lets `asker` in, with nothing more.
    pub fn new(asker: T) -> Self {
        Self { asker, main: None, headers: HeaderMap::new() }
    }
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
    pub(crate) fn path(&self) -> String {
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
        if READ.contains(&self.method) {
            return self.path();
        }
        self.sender().unwrap_or_else(|| "/".to_owned())
    }

    fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name)?.to_str().ok()
    }

    /// Whether the client has the value of a prop with this key ([`Props::once`]).
    #[must_use]
    pub fn keeps(&self, key: &str) -> bool {
        let keys = self.header("x-inertia-except-once-props").filter(|_| self.is_visit());
        keys.is_some_and(|keys| keys.split(',').any(|one| one == key))
    }

    /// Whether a browser asks for a page of its tab, and not for a frame, an image or the answer of a `fetch`.
    fn opens_page(&self) -> bool {
        let takes_html =
            self.header(ACCEPT.as_str()).is_some_and(|kinds| kinds.contains("text/html"));
        takes_html && self.header("sec-fetch-dest").is_none_or(|place| place == "document")
    }

    fn is_visit(&self) -> bool {
        self.header("x-inertia") == Some("true")
    }

    /// Whether the tab of a visit has the version `version` of the web app.
    fn is_of(&self, version: &str) -> bool {
        self.header("x-inertia-version") == Some(version)
    }
}

/// A reply of the app `A`.
type ReplyOf<A> = Reply<<A as App>::Refusal>;
type Later<T> = Pin<Box<dyn Future<Output = T> + Send>>;
/// The guard and the handler of a page whose path matches. `Asks::Again` is for the page of a refused action.
type RunPage<A> = Box<dyn FnOnce(A, Request, Asks) -> Later<ReplyOf<A>> + Send>;
/// The same for an action. `Err` is the answer to a request that is not one of a page of the app.
type RunAction<A> = Box<dyn FnOnce(A, Request, Body) -> Later<Result<ReplyOf<A>, Response>> + Send>;
/// The same for an endpoint. `Err` is the answer of the guard.
type RunEndpoint<A> =
    Box<dyn FnOnce(A, Request, extract::Request) -> Later<Result<Response, ReplyOf<A>>> + Send>;
/// Gives what runs for a path that matches.
type Find<R> = Box<dyn Fn(&str) -> Option<R> + Send + Sync>;

/// Why a page runs.
#[derive(Clone, Copy, PartialEq)]
enum Asks {
    /// The browser asks for its URL.
    Url,
    /// An action shows it with the errors of a form: at the URL that the action gave.
    Again,
}

enum Row<A: App> {
    Page(Find<RunPage<A>>),
    Action(Find<RunAction<A>>),
    Endpoint(&'static [Method], Find<RunEndpoint<A>>),
}

/// The handler of a page for the asker `K`: [`page_handler`] makes it.
pub type PageHandler<A, K, P, S, T> =
    Arc<dyn Fn(A, K, Request, P, S) -> Later<Result<T, ReplyOf<A>>> + Send + Sync>;

/// The handler of an action for the asker `K`: [`action_handler`] makes it.
pub type ActionHandler<A, K, B> =
    Arc<dyn Fn(A, K, Request, B) -> Later<Result<ReplyOf<A>, ReplyOf<A>>> + Send + Sync>;

/// The handler of an endpoint for the asker `K`: [`endpoint_handler`] makes it.
pub type EndpointHandler<A, K, P> =
    Arc<dyn Fn(A, K, extract::Request, P) -> Later<Response> + Send + Sync>;

/// The handler of a page. It gets the app, who asks, the request, and the parameters of the path and of the query.
pub fn page_handler<A, K, P, S, T, F, R>(handler: F) -> PageHandler<A, K, P, S, T>
where
    A: App,
    F: Fn(A, K, Request, P, S) -> R + Send + Sync + 'static,
    R: Future<Output = Result<T, ReplyOf<A>>> + Send + 'static,
{
    Arc::new(move |app, asker, request, params, search| {
        Box::pin(handler(app, asker, request, params, search))
    })
}

/// The handler of an action. It gets the app, who asks, the request and the body. The parameters of the path are only for
/// the guard, which gives what they name.
pub fn action_handler<A, K, B, F, R>(handler: F) -> ActionHandler<A, K, B>
where
    A: App,
    F: Fn(A, K, Request, B) -> R + Send + Sync + 'static,
    R: Future<Output = Result<ReplyOf<A>, ReplyOf<A>>> + Send + 'static,
{
    Arc::new(move |app, asker, request, body| Box::pin(handler(app, asker, request, body)))
}

/// The handler of an endpoint. It gets the app, who asks, the HTTP request and the parameters of the path.
pub fn endpoint_handler<A, K, P, F, R>(handler: F) -> EndpointHandler<A, K, P>
where
    F: Fn(A, K, extract::Request, P) -> R + Send + Sync + 'static,
    R: Future<Output: IntoResponse> + Send + 'static,
{
    Arc::new(move |app, asker, request, params| {
        let answer = handler(app, asker, request, params);
        Box::pin(async move { answer.await.into_response() })
    })
}

/// The pages, the actions and the endpoints of one origin, with their handlers. When a path matches two of them, the
/// first one counts.
pub struct Inertia<A: App> {
    rows: Vec<Row<A>>,
}

impl<A: App> Default for Inertia<A> {
    fn default() -> Self {
        Self::new()
    }
}

impl<A: App> Inertia<A> {
    /// An origin with no paths.
    #[must_use]
    pub const fn new() -> Self {
        Self { rows: Vec::new() }
    }

    /// Adds `page`.
    ///
    /// # Panics
    ///
    /// When the fields of `P` are not the parameters of the path, or when `S` is no struct and not `()`.
    #[must_use]
    pub fn page<P, S, T, W>(
        mut self,
        page: Page<P, S, T, W>,
        handler: PageHandler<A, A::Asker, P, S, T>,
    ) -> Self
    where
        A: Lets<W>,
        P: DeserializeOwned + Send + 'static,
        S: DeserializeOwned + Send + 'static,
        T: Props + 'static,
        W: Send + Sync + 'static,
    {
        page.path.check();
        fields_of::<S>();
        let page = Arc::new(page);
        let find = move |pathname: &str| -> Option<RunPage<A>> {
            let (params, read) = page.path.find(pathname)?;
            let (page, handler) = (page.clone(), handler.clone());
            Some(Box::new(move |app, request, asks| {
                Box::pin(async move {
                    let entered = match app.let_in(&page.who, &request, &params).await {
                        Ok(entered) => entered,
                        Err(refusal) => return refusal,
                    };
                    let Let { asker, main, headers } = entered;
                    // After the guard: before it, an old name of a thing
                    // would tell its main name to a person who must not know it.
                    if asks == Asks::Url
                        && let Some((name, value)) = main
                    {
                        let path = path_of(page.path.pattern, &params.with(name, value));
                        let query = request.url.query().map(|query| format!("?{query}"));
                        return redirect(path + &query.unwrap_or_default()).with(headers);
                    }
                    if asks == Asks::Url && request.is_visit() && !request.is_of(app.version()) {
                        return away(request.url.as_str(), headers);
                    }
                    let search = match read_texts(request.url.query_pairs()) {
                        Ok(search) => search,
                        Err(message) => return Kind::Wrong(message).reply().with(headers),
                    };
                    let url = request.path();
                    let props = handler(app, asker, request, read, search).await;
                    props.map_or_else(|reply| reply, |props| shown(&props, url)).with(headers)
                })
            }))
        };
        self.rows.push(Row::Page(Box::new(find)));
        self
    }

    /// Adds `action`.
    ///
    /// # Panics
    ///
    /// When the fields of `P` are not the parameters of the path.
    #[must_use]
    pub fn action<P, B, W>(
        mut self,
        action: PageAction<P, B, W>,
        handler: ActionHandler<A, A::Asker, B>,
    ) -> Self
    where
        A: Lets<W>,
        P: DeserializeOwned + Send + 'static,
        B: DeserializeOwned + Send + 'static,
        W: Send + Sync + 'static,
    {
        action.path.check();
        let action = Arc::new(action);
        let find = move |pathname: &str| -> Option<RunAction<A>> {
            let (params, _) = action.path.find(pathname)?;
            let (action, handler) = (action.clone(), handler.clone());
            Some(Box::new(move |app: A, request: Request, body: Body| {
                Box::pin(async move {
                    let Let { asker, headers, .. } =
                        match app.let_in(&action.who, &request, &params).await {
                            Ok(entered) => entered,
                            Err(refusal) => return Ok(refusal),
                        };
                    if request.header(ORIGIN.as_str())
                        != Some(&app.url().origin().ascii_serialization())
                    {
                        return Err(StatusCode::FORBIDDEN.into_response());
                    }
                    // axum refuses a body over 2 MB.
                    let bytes = Bytes::from_request(extract::Request::new(body), &()).await;
                    let bytes = bytes.map_err(IntoResponse::into_response)?;
                    let json: &[u8] = if bytes.is_empty() { b"{}" } else { &bytes };
                    let reply = match serde_json::from_slice(json) {
                        Ok(body) => {
                            handler(app, asker, request, body).await.unwrap_or_else(|reply| reply)
                        }
                        Err(error) => Kind::Wrong(error.to_string()).reply(),
                    };
                    Ok(reply.with(headers))
                })
            }))
        };
        self.rows.push(Row::Action(Box::new(find)));
        self
    }

    /// Adds `endpoint`.
    ///
    /// # Panics
    ///
    /// When the fields of `P` are not the parameters of the path.
    #[must_use]
    pub fn endpoint<P, W>(
        mut self,
        endpoint: Endpoint<P, W>,
        handler: EndpointHandler<A, A::Asker, P>,
    ) -> Self
    where
        A: Lets<W>,
        P: DeserializeOwned + Send + 'static,
        W: Send + Sync + 'static,
    {
        endpoint.path.check();
        let methods = endpoint.methods;
        let endpoint = Arc::new(endpoint);
        let find = move |pathname: &str| -> Option<RunEndpoint<A>> {
            let (params, read) = endpoint.path.find(pathname)?;
            let (endpoint, handler) = (endpoint.clone(), handler.clone());
            Some(Box::new(move |app, asked, mut request| {
                Box::pin(async move {
                    let Let { asker, headers, .. } =
                        app.let_in(&endpoint.who, &asked, &params).await?;
                    if endpoint.most() == 0 {
                        *request.body_mut() = Body::empty();
                    }
                    let mut answer = handler(app, asker, request, read).await;
                    answer.headers_mut().extend(headers);
                    Ok(answer)
                })
            }))
        };
        self.rows.push(Row::Endpoint(methods, Box::new(find)));
        self
    }

    /// The answer of the page, the action or the endpoint at the path of `request`. `None`: the path is of none of them.
    ///
    /// # Errors
    ///
    /// An answer that cannot be written: a header or the JSON of a page.
    pub async fn fetch(
        &self,
        app: &A,
        request: extract::Request,
    ) -> Result<Option<Response>, Fault> {
        let (parts, body) = request.into_parts();
        let asked = Request::new(app, &parts);
        let pathname = parts.uri.path();
        for row in &self.rows {
            let reply = match row {
                Row::Page(find) => {
                    let Some(run) = find(pathname) else { continue };
                    if !READ.contains(&parts.method) {
                        return not_allowed(READ).map(Some);
                    }
                    run(app.clone(), asked.clone(), Asks::Url).await
                }
                Row::Action(find) => {
                    let Some(run) = find(pathname) else { continue };
                    if parts.method != Method::POST {
                        return not_allowed(&[Method::POST]).map(Some);
                    }
                    match run(app.clone(), asked.clone(), body).await {
                        Ok(Reply { kind: Kind::Again { href, errors }, .. }) => {
                            self.again(app, &asked, &href, errors).await
                        }
                        Ok(reply) => reply,
                        Err(answer) => return Ok(Some(answer)),
                    }
                }
                Row::Endpoint(methods, find) => {
                    let Some(run) = find(pathname) else { continue };
                    if !methods.is_empty() && !methods.contains(&parts.method) {
                        return not_allowed(methods).map(Some);
                    }
                    let request = extract::Request::from_parts(parts, body);
                    match run(app.clone(), asked.clone(), request).await {
                        Ok(answer) => return Ok(Some(answer)),
                        Err(refusal) => refusal,
                    }
                }
            };
            return answer(app, &asked, reply).await.map(Some);
        }
        Ok(None)
    }

    /// The page at `href` with `errors`, for the visit `request` of an action. When this page redirects, it is the page where the
    /// redirect goes: the client then still gets the errors.
    async fn again(&self, app: &A, request: &Request, href: &str, errors: Value) -> ReplyOf<A> {
        let mut reply = self.page_of(app, request, href).await;
        if let Kind::Redirect(href) = &reply.kind {
            reply = self.page_of(app, request, href).await;
        }
        if let Kind::Page { props, .. } = &mut reply.kind {
            props.insert("errors".into(), errors);
        }
        reply
    }

    /// The page at `href`, for the visit `request` of an action.
    async fn page_of(&self, app: &A, request: &Request, href: &str) -> ReplyOf<A> {
        let url = match app.url().join(href) {
            Ok(url) => url,
            Err(error) => return error.into(),
        };
        let run = self.rows.iter().find_map(|row| match row {
            Row::Page(find) => find(url.path()),
            Row::Action(..) | Row::Endpoint(..) => None,
        });
        let Some(run) = run else {
            return Kind::Wrong(format!("{href} is no page")).reply();
        };
        let request = Request { method: Method::GET, url, headers: request.headers.clone() };
        run(app.clone(), request, Asks::Again).await
    }
}

/// 405, with the methods that the path has.
fn not_allowed(methods: &[Method]) -> Result<Response, Fault> {
    let methods: Vec<_> = methods.iter().map(Method::as_str).collect();
    let allow = [(ALLOW, HeaderValue::from_str(&methods.join(","))?)];
    Ok((StatusCode::METHOD_NOT_ALLOWED, allow).into_response())
}

/// The answer of `reply` to `request`, for an endpoint that answers with a page or with a failure of the web app.
///
/// # Errors
///
/// An answer that cannot be written: a header or the JSON of a page.
pub async fn answer<A: App>(
    app: &A,
    request: &Request,
    reply: Reply<A::Refusal>,
) -> Result<Response, Fault> {
    let Reply { kind, headers } = reply;
    let mut answer = match kind {
        Kind::Redirect(href) => {
            (StatusCode::SEE_OTHER, [(LOCATION, HeaderValue::from_str(&href)?)]).into_response()
        }
        Kind::Away(url) => {
            let (status, name) = if request.is_visit() {
                (StatusCode::CONFLICT, X_INERTIA_LOCATION)
            } else {
                (StatusCode::FOUND, LOCATION)
            };
            (status, [(name, HeaderValue::from_str(&url)?)]).into_response()
        }
        Kind::Failure { status, refusal } => failed(app, request, status, refusal).await?,
        Kind::Fault(fault) => {
            let (status, refusal) = app.fault(fault);
            failed(app, request, status, refusal).await?
        }
        Kind::Wrong(message) => {
            (StatusCode::BAD_REQUEST, [(CONTENT_TYPE, TEXT)], message).into_response()
        }
        // Only an action gives it, and `fetch` makes its page.
        Kind::Again { .. } => return Err("only an action shows a page again".into()),
        Kind::Page { component, props, once, url } => {
            show(app, request, StatusCode::OK, component, (props, once), &url)?
        }
    };
    answer.headers_mut().extend(headers);
    Ok(answer)
}

/// The error page for a visit and for a browser that opens a page, and text for another request.
async fn failed<A: App>(
    app: &A,
    request: &Request,
    status: StatusCode,
    refusal: A::Refusal,
) -> Result<Response, Fault> {
    if !request.is_visit() && !request.opens_page() {
        return Ok((status, [(CONTENT_TYPE, TEXT)], refusal.to_string()).into_response());
    }
    let props = fields(&app.error(request, status, refusal).await)?;
    show(app, request, status, A::Error::COMPONENT, (props, None), &request.page())
}

/// The page as JSON for a visit, and in the HTML document for a first load.
fn show(
    app: &impl App,
    request: &Request,
    status: StatusCode,
    component: &str,
    (mut props, mut once): (Fields, Option<Once>),
    url: &str,
) -> Result<Response, Fault> {
    // `errors` is always there.
    props.entry("errors".into()).or_insert_with(|| json!({}));
    // A partial reload: Inertia keeps the props that it did not ask for.
    if request.is_visit()
        && request.header("x-inertia-partial-component") == Some(component)
        && let Some(asked) = request.header("x-inertia-partial-data")
    {
        props.retain(|name, _| name == "errors" || asked.split(',').any(|asked| asked == name));
        // The client keeps its old value here, so it must not get the new key.
        once = once.filter(|once| props.contains_key(once.prop));
    }
    if let Some(once) = &once
        && request.keeps(&once.key)
    {
        props.remove(once.prop);
    }
    let version = app.version();
    let page = PageObject { component, props, url, version, once_props: once };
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
