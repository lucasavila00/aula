//! The replies of a handler.

use std::error::Error;

use axum::http::{HeaderMap, StatusCode};
use serde::Serialize;
use serde_json::{Value, to_value};

use crate::page::{Fields, Once, Props, fields};
use crate::server::Request;

/// An error that no handler handles.
pub type Fault = Box<dyn Error + Send + Sync>;

/// The answer of a handler that is not the props of its page. An error of Rust is one too: `?` ends the
/// handler, and [`App::fault`](crate::App::fault) says what the person reads. `W` is why the app refuses a request: the
/// [`App::Refusal`](crate::App::Refusal) of the app.
pub struct Reply<W = String> {
    pub(crate) kind: Kind<W>,
    /// More headers of the answer.
    pub(crate) headers: HeaderMap,
}

impl<W> Kind<W> {
    pub(crate) fn reply(self) -> Reply<W> {
        Reply { kind: self, headers: HeaderMap::new() }
    }
}

impl<W> Reply<W> {
    /// The reply with more headers.
    #[must_use]
    pub(crate) fn with(mut self, headers: HeaderMap) -> Self {
        self.headers.extend(headers);
        self
    }
}

pub(crate) enum Kind<W> {
    Redirect(String),
    Away(String),
    Failure {
        status: StatusCode,
        refusal: W,
    },
    /// A request that no page of the app sends. The text is for who wrote it.
    Wrong(String),
    Again {
        href: String,
        errors: Value,
    },
    Page {
        component: &'static str,
        props: Fields,
        once: Option<Once>,
        url: String,
    },
    Fault(Fault),
}

impl<W, E: Error + Send + Sync + 'static> From<E> for Reply<W> {
    fn from(error: E) -> Self {
        fault(error.into())
    }
}

/// An error of Rust that is in a box already: `?` of a handler takes the other ones.
#[must_use]
pub fn fault<W>(fault: Fault) -> Reply<W> {
    Kind::Fault(fault).reply()
}

/// 303 to a page of the app.
#[must_use]
pub fn redirect<W>(href: impl Into<String>) -> Reply<W> {
    Kind::Redirect(href.into()).reply()
}

/// A URL outside the pages, with more headers (a cookie, for example). A visit gets 409 and
/// `X-Inertia-Location`. Any other request gets 302.
#[must_use]
pub fn away<W>(url: impl Into<String>, headers: HeaderMap) -> Reply<W> {
    Kind::Away(url.into()).reply().with(headers)
}

/// The error page for a visit and for a browser that opens a page, plain text for any other request.
#[must_use]
pub fn failure<W>(status: StatusCode, refusal: impl Into<W>) -> Reply<W> {
    Kind::Failure { status, refusal: refusal.into() }.reply()
}

/// Only for an action that is refused: the page at `href` of the app, a path and its query, with `errors`.
/// Each field of `errors` is an error of a form of the page, which the client gives to `onError`.
#[must_use]
pub fn page_again<W>(href: impl Into<String>, errors: &impl Serialize) -> Reply<W> {
    match to_value(errors) {
        Ok(errors) => Kind::Again { href: href.into(), errors }.reply(),
        Err(error) => error.into(),
    }
}

/// The page of `props` at the URL of `request`, with more headers: for a component that is not the one of its path in the
/// declaration, and for an action that shows a page.
#[must_use]
pub fn page_here<T: Props, W>(request: &Request, props: &T, headers: HeaderMap) -> Reply<W> {
    shown(props, request.path()).with(headers)
}

/// The page of `props` at `url`.
pub(crate) fn shown<T: Props, W>(props: &T, url: String) -> Reply<W> {
    let once = props.once();
    match fields(props) {
        Ok(props) => Kind::Page { component: T::COMPONENT, props, once, url }.reply(),
        Err(error) => error.into(),
    }
}
