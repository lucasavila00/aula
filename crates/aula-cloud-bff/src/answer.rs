//! The answers that more than one route gives, and the error of a request.

use std::error::Error;
use std::fmt;

use aula_cloud_contract::inertia::Reply;
use aula_diagnostic::causes;
use axum::http::{HeaderName, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};

/// The header of an answer that no page of another origin can put in itself, as an image or a script: the
/// request has the cookies of the person, and the answer can be private.
pub const SAME_ORIGIN: (HeaderName, HeaderValue) = (
    HeaderName::from_static("cross-origin-resource-policy"),
    HeaderValue::from_static("same-origin"),
);

/// The issuer is down. The person reads `again`, and the log gets the causes.
#[derive(Debug)]
pub struct Down {
    pub again: String,
    pub causes: String,
}

impl fmt::Display for Down {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.again, self.causes)
    }
}

impl Error for Down {}

/// An error that no route handles. A request gets 503 for `Down`, 409 when another change came at the same time, and
/// 500 for each other one. The log of the server gets the error. A visit of the web app gets it on the error page.
#[derive(Debug)]
pub struct Failure(pub Box<dyn Error + Send + Sync>);

impl<E: Into<Box<dyn Error + Send + Sync>>> From<E> for Failure {
    fn from(error: E) -> Self {
        Self(error.into())
    }
}

impl From<Failure> for Reply {
    fn from(failure: Failure) -> Self {
        aula_cloud_contract::inertia::fault(failure.0)
    }
}

impl Failure {
    /// Writes the error to the log, and gives the status and what the person reads.
    pub fn told(&self) -> (StatusCode, String) {
        eprintln!("aula-cloud error: {self}");
        self.says()
    }

    /// The status and what the person or the agent reads.
    pub fn says(&self) -> (StatusCode, String) {
        match self.0.downcast_ref::<Down>() {
            Some(down) => (StatusCode::SERVICE_UNAVAILABLE, down.again.clone()),
            None if self.is_overtaken() => (
                StatusCode::CONFLICT,
                "another change came at the same time, and nothing of this one is kept: try again"
                    .to_owned(),
            ),
            None => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "aula-cloud failed: its log has the error".to_owned(),
            ),
        }
    }

    /// Whether Postgres refused the transaction because of another one: a row that is there already, or two
    /// transactions that wait for each other.
    fn is_overtaken(&self) -> bool {
        let code = self.0.downcast_ref::<sqlx::Error>();
        let code = code.and_then(|error| error.as_database_error()?.code());
        matches!(code.as_deref(), Some("23505" | "40P01"))
    }
}

/// The error and its causes, in one line.
impl fmt::Display for Failure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&causes(&*self.0))
    }
}

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        let (status, message) = self.told();
        text(status, message)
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
