//! The answers that more than one route gives, and the error of a request.

use std::error::Error;
use std::fmt;

use axum::body::Body;
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};

/// The headers of a cross-origin isolated page.
pub const ISOLATION: [(HeaderName, HeaderValue); 3] = [
    (
        HeaderName::from_static("cross-origin-opener-policy"),
        HeaderValue::from_static("same-origin"),
    ),
    (
        HeaderName::from_static("cross-origin-embedder-policy"),
        HeaderValue::from_static("require-corp"),
    ),
    (
        HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("same-origin"),
    ),
];

/// An error that no route handles. A request gets 500, and the log of the server gets the error.
pub struct Failure(Box<dyn Error + Send + Sync>);

impl<E: Into<Box<dyn Error + Send + Sync>>> From<E> for Failure {
    fn from(error: E) -> Self {
        Self(error.into())
    }
}

/// The error and its causes, in one line.
impl fmt::Display for Failure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(f)?;
        let mut cause = self.0.source();
        while let Some(error) = cause {
            write!(f, ": {error}")?;
            cause = error.source();
        }
        Ok(())
    }
}

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        eprintln!("aula-cloud error: {self}");
        text(StatusCode::INTERNAL_SERVER_ERROR, "aula-cloud failed: its log has the error")
    }
}

/// A plain text answer.
pub fn text(status: StatusCode, message: impl fmt::Display) -> Response {
    plain(status, format!("{message}\n"))
}

/// The text answer of a refused page or action: with no line end.
pub fn plain(status: StatusCode, message: impl Into<Body>) -> Response {
    let kind = HeaderValue::from_static("text/plain; charset=utf-8");
    (status, [(header::CONTENT_TYPE, kind)], message.into()).into_response()
}

/// The browser goes to `url`.
pub fn found(url: &str) -> Result<Response, Failure> {
    Ok((StatusCode::FOUND, [(header::LOCATION, HeaderValue::from_str(url)?)]).into_response())
}

/// The browser leaves the pages of the web app for `url`. A visit of the web app (`headers` of the
/// request) gets 409 and `X-Inertia-Location`: only a full load can leave the app.
pub fn away(headers: &HeaderMap, url: &str) -> Result<Response, Failure> {
    if headers.get("x-inertia").is_none_or(|value| value != "true") {
        return found(url);
    }
    Ok((StatusCode::CONFLICT, [("x-inertia-location", HeaderValue::from_str(url)?)])
        .into_response())
}
