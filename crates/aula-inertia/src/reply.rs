//! The replies of a handler.

use std::error::Error;

use axum::http::{HeaderMap, StatusCode};
use serde::Serialize;
use serde_json::value::{RawValue, to_raw_value};

use crate::page::{Fields, Once, Props, fields};
use crate::path::Page;
use crate::server::Request;

/// An error that no handler handles.
pub type Fault = Box<dyn Error + Send + Sync>;

/// The answer of a handler that is not the props of its page. An error of Rust is one too: `?` ends the
/// handler, and [`App::fault`](crate::App::fault) says what the person reads.
pub struct Reply {
    pub(crate) kind: Kind,
    /// More headers of the answer.
    pub(crate) headers: HeaderMap,
}

impl Kind {
    pub(crate) fn reply(self) -> Reply {
        Reply { kind: self, headers: HeaderMap::new() }
    }
}

impl Reply {
    /// The reply with more headers.
    #[must_use]
    pub fn with(mut self, headers: HeaderMap) -> Self {
        self.headers.extend(headers);
        self
    }
}

pub(crate) enum Kind {
    Redirect(String),
    Away(String),
    Failure { status: StatusCode, message: String },
    Refused(String),
    Again { href: String, errors: Box<RawValue> },
    Page { component: &'static str, props: Fields, once: Option<Once>, url: String },
    Fault(Fault),
}

impl<E: Error + Send + Sync + 'static> From<E> for Reply {
    fn from(error: E) -> Self {
        fault(error.into())
    }
}

/// An error of Rust that is in a box already: `?` of a handler takes the other ones.
#[must_use]
pub fn fault(fault: Fault) -> Reply {
    Kind::Fault(fault).reply()
}

/// 303 to a page of the app.
#[must_use]
pub fn redirect(href: impl Into<String>) -> Reply {
    Kind::Redirect(href.into()).reply()
}

/// A URL outside the pages, with more headers (a cookie, for example). A visit gets 409 and
/// `X-Inertia-Location`. Any other request gets 302.
#[must_use]
pub fn away(url: impl Into<String>, headers: HeaderMap) -> Reply {
    Kind::Away(url.into()).reply().with(headers)
}

/// The error page for a visit, plain text for any other request.
#[must_use]
pub fn failure(status: StatusCode, message: impl Into<String>) -> Reply {
    Kind::Failure { status, message: message.into() }.reply()
}

/// Only for an action: it shows `page` with `props`, at the link of `params` and `search`.
#[must_use]
pub fn page_at<P: Serialize, S: Serialize, T: Props, W>(
    page: &Page<P, S, T, W>,
    params: &P,
    search: &S,
    props: &T,
) -> Reply {
    shown(props, page.href(params, search))
}

/// Only for an action that is refused: the page at `href` of the app, a path and its query, with `errors`.
/// Each field of `errors` is an error of a form of the page, which the client gives to `onError`.
#[must_use]
pub fn page_again(href: impl Into<String>, errors: &impl Serialize) -> Reply {
    match to_raw_value(errors) {
        Ok(errors) => Kind::Again { href: href.into(), errors }.reply(),
        Err(error) => error.into(),
    }
}

/// The page of `props` at the URL of `request`, with more headers, for a component that is not the one of its path in the
/// declaration.
#[must_use]
pub fn page_here<T: Props>(request: &Request, props: &T, headers: HeaderMap) -> Reply {
    shown(props, request.path()).with(headers)
}

/// The page of `props` at `url`.
pub(crate) fn shown<T: Props>(props: &T, url: String) -> Reply {
    let once = props.once();
    match fields(props) {
        Ok(props) => Kind::Page { component: T::COMPONENT, props, once, url }.reply(),
        Err(error) => error.into(),
    }
}
