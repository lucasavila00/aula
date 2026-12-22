//! The answers that more than one route gives, and the error of a request.

use std::error::Error;
use std::{fmt, io};

use aula_inertia::Reply;
use axum::http::{HeaderName, HeaderValue, StatusCode, header};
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
#[derive(Debug)]
pub struct Failure(pub Box<dyn Error + Send + Sync>);

impl<E: Into<Box<dyn Error + Send + Sync>>> From<E> for Failure {
    fn from(error: E) -> Self {
        Self(error.into())
    }
}

impl From<Failure> for Reply {
    fn from(failure: Failure) -> Self {
        io::Error::other(failure.0).into()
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
    let kind = HeaderValue::from_static("text/plain; charset=utf-8");
    (status, [(header::CONTENT_TYPE, kind)], format!("{message}\n")).into_response()
}

/// The browser goes to `url`.
pub fn found(url: &str) -> Result<Response, Failure> {
    Ok((StatusCode::FOUND, [(header::LOCATION, HeaderValue::from_str(url)?)]).into_response())
}
