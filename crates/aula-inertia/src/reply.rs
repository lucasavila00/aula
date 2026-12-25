//! The replies of a handler.

use std::error::Error;

use axum::http::{HeaderMap, StatusCode};
use serde::Serialize;
use serde_json::value::{RawValue, to_raw_value};

use crate::page::{Fields, Props, fields};
use crate::path::Page;
use crate::server::Request;

/// An error that no handler handles.
pub type Fault = Box<dyn Error + Send + Sync>;

/// The answer of a handler that is not the props of its page. An error of Rust is one too: `?` ends the
/// handler, and [`App::fault`](crate::App::fault) says what the person reads.
pub struct Reply(pub(crate) Kind);

pub(crate) enum Kind {
    Redirect(String),
    Away { url: String, headers: HeaderMap },
    Failure { status: StatusCode, message: String },
    Refused(String),
    Again { href: String, errors: Box<RawValue> },
    Page { component: &'static str, props: Fields, url: String, headers: HeaderMap },
    Fault(Fault),
}

impl<E: Error + Send + Sync + 'static> From<E> for Reply {
    fn from(error: E) -> Self {
        fault(error.into())
    }
}

/// An error of Rust that is in a box already: `?` of a handler takes the other ones.
/// [`App::fault`](crate::App::fault) gives its status and its message.
#[must_use]
pub fn fault(fault: Fault) -> Reply {
    Reply(Kind::Fault(fault))
}

/// 303 to a page of the app.
#[must_use]
pub fn redirect(href: impl Into<String>) -> Reply {
    Reply(Kind::Redirect(href.into()))
}

/// A URL outside the pages, with more headers (a cookie, for example). A visit gets 409 and
/// `X-Inertia-Location`. Any other request gets 302.
#[must_use]
pub fn away(url: impl Into<String>, headers: HeaderMap) -> Reply {
    Reply(Kind::Away { url: url.into(), headers })
}

/// The error page for a visit, plain text for any other request.
#[must_use]
pub fn failure(status: StatusCode, message: impl Into<String>) -> Reply {
    Reply(Kind::Failure { status, message: message.into() })
}

/// Only for an action: it shows `page` with `props`, at the link of `params` and `search`.
#[must_use]
pub fn page_at<P: Serialize, S: Serialize, T: Props>(
    page: &Page<P, S, T>,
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
        Ok(errors) => Reply(Kind::Again { href: href.into(), errors }),
        Err(error) => error.into(),
    }
}

/// The page of `props` at the URL of `request`, with more headers, for a component that is not the one of its path in the
/// declaration.
#[must_use]
pub fn page_here<T: Props>(request: &Request, props: &T, headers: HeaderMap) -> Reply {
    page_with(props, request.path(), headers)
}

/// The page of `props` at `url`.
pub(crate) fn shown<T: Props>(props: &T, url: String) -> Reply {
    page_with(props, url, HeaderMap::new())
}

fn page_with<T: Props>(props: &T, url: String, headers: HeaderMap) -> Reply {
    match fields(props) {
        Ok(props) => Reply(Kind::Page { component: T::COMPONENT, props, url, headers }),
        Err(error) => error.into(),
    }
}
