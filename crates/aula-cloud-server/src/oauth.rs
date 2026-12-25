//! The OAuth server of the MCP clients (ADR 28). The issuer of the install is only the sign-in:
//!
//! 1. A client registers (`/register`) and opens `/authorize`: the person allows it on the consent
//!    page, and signs in at the issuer.
//! 2. `/callback` gives the client a code of the app, and the client takes its tokens at `/token`.
//!    The sign-in (`sign_in.rs`) keeps the refresh token of the issuer, and the grant is what the person
//!    allowed to the client.
//! 3. Each token of the app is a key of that sign-in. An old refresh token of the app that comes back ends the
//!    sign-in: two clients have its tokens.
//!
//! The first row of a client in the database comes after the sign-in of a person. Before that, the server
//! seals what it must know again (`sealed`), and the client and the browser keep it.
//!
//! It is our own: the core of `oxide-auth` has had no release since June 2024, and the newer crates have
//! almost no users.

mod authorize;
mod client;
mod token;

use std::sync::Arc;

use aula_cloud_contract::{AUTHORIZE, MCP, OAUTH_RESOURCE, REGISTER, TOKEN};
use axum::Json;
use axum::body::{Body, Bytes};
use axum::extract::Request;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures_util::StreamExt as _;
use serde_json::json;

#[cfg(test)]
pub use self::authorize::tests as sign_ins;
pub use self::authorize::{authorize, callback};
use crate::answer::{Failure, text};
use crate::limits::limited;
use crate::pages::WebApp;
use crate::server::Server;
use crate::session::{id_of, now};
use crate::sign_in::{Person, Renewed};

/// The most bytes that the server reads of the body of a request that it refuses.
const MOST_READ: usize = 8 << 20;

/// What a client must know of the OAuth server.
pub async fn authorization_server(app: WebApp, (): (), request: Request, (): ()) -> Response {
    let app = app.server.settings.app.url.clone();
    let about = json!({
        "issuer": app,
        "authorization_endpoint": format!("{app}{}", AUTHORIZE.href(&())),
        "token_endpoint": format!("{app}{}", TOKEN.href(&())),
        "protected_resources": [format!("{app}{}", MCP.href(&()))],
        "registration_endpoint": format!("{app}{}", REGISTER.href(&())),
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": client::AUTH_METHODS,
        "revocation_endpoint": format!("{app}{}", TOKEN.href(&())),
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": true,
        "client_id_metadata_document_supported": false,
    });
    open(request, async |_| Json(about)).await
}

/// What a client must know of the MCP server.
pub async fn protected_resource(app: WebApp, (): (), request: Request, (): ()) -> Response {
    let app = &app.server.settings.app.url;
    let about = json!({
        "resource": format!("{app}{}", MCP.href(&())),
        "authorization_servers": [app],
        "bearer_methods_supported": ["header"],
        "resource_name": "aula-cloud",
    });
    open(request, async |_| Json(about)).await
}

/// `/register`.
pub async fn register(app: WebApp, (): (), request: Request, (): ()) -> Response {
    open(request, async |request| client::register(&app.server, posted(request)?.into_body()).await)
        .await
}

/// `/token`.
pub async fn token(app: WebApp, (): (), request: Request, (): ()) -> Response {
    open(request, async |request| {
        let (parts, body) = posted(request)?.into_parts();
        token::token(&app.server, &parts.headers, body).await
    })
    .await
}

/// `/mcp`: the tools, for a person who signed in.
pub async fn tools(app: WebApp, (): (), request: Request, (): ()) -> Response {
    open(request, async |request| -> Result<Response, OAuthError> {
        let (parts, body) = request.into_parts();
        let person = match signed_in(&app.server, &parts.headers).await? {
            Ok(person) => person,
            Err(refusal) => return Ok(refusal),
        };
        let request = Request::from_parts(parts, body);
        let mut request = match limited(&app.server, &person, request).await? {
            Ok(request) => request,
            Err(refusal) => return Ok(refusal),
        };
        // The tools read it.
        request.extensions_mut().insert(person);
        Ok(app.tools.handle(request).await.into_response())
    })
    .await
}

/// A request with POST, or the error of OAuth for another method.
fn posted(request: Request) -> Result<Request, OAuthError> {
    if request.method() == Method::POST {
        return Ok(request);
    }
    Err(OAuthError::Refused {
        status: StatusCode::METHOD_NOT_ALLOWED,
        code: "invalid_request",
        description: "Method not allowed: use POST".to_owned(),
        challenge: None,
    })
}

/// The person of the access token of a request, or the refusal.
async fn signed_in(
    server: &Arc<Server>,
    headers: &HeaderMap,
) -> Result<Result<Person, Response>, OAuthError> {
    let about = format!("{}{}", server.settings.app.url, OAUTH_RESOURCE.href(&()));
    let challenge = format!(r#"Bearer realm="OAuth", resource_metadata="{about}""#);
    let Some(token) = bearer(headers) else {
        let challenge = [(header::WWW_AUTHENTICATE, HeaderValue::from_str(&challenge)?)];
        return Ok(Err((StatusCode::UNAUTHORIZED, NOT_KEPT, challenge).into_response()));
    };
    let (id, now) = (id_of(token), now()?);
    let sign_in = sqlx::query_scalar!(
        r#"SELECT "grant" FROM oauth_tokens WHERE id = ? AND expires_at > ?"#,
        id,
        now,
    )
    .fetch_optional(&server.database)
    .await?;
    let renewed = match sign_in {
        Some(sign_in) => server.renew(sign_in).await?,
        None => Renewed::Ended,
    };
    match renewed {
        Renewed::Signed(person) => Ok(Ok(person)),
        Renewed::Unavailable => Ok(Err(text(StatusCode::SERVICE_UNAVAILABLE, server.try_again()))),
        Renewed::Ended => Err(OAuthError::Refused {
            status: StatusCode::UNAUTHORIZED,
            code: "invalid_token",
            description: "Invalid access token".to_owned(),
            challenge: Some(format!(r#"{challenge}, error="invalid_token""#)),
        }),
    }
}

/// The token of `Authorization: Bearer <token>`.
fn bearer(headers: &HeaderMap) -> Option<&str> {
    let (scheme, token) = headers.get(header::AUTHORIZATION)?.to_str().ok()?.split_once(' ')?;
    let token = token.trim_start();
    let one = !token.is_empty() && !token.contains([' ', ',', '\t']);
    (scheme.eq_ignore_ascii_case("bearer") && one).then_some(token)
}

/// The answer that `answer` gives, which a page of any origin can read: a client in a browser asks from its own origin.
/// A token is not a cookie: the page must have it.
async fn open<R: IntoResponse>(
    request: Request,
    answer: impl AsyncFnOnce(Request) -> R,
) -> Response {
    let origin = request.headers().get(header::ORIGIN).cloned();
    let mut answer = if request.method() == Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else {
        answer(request).await.into_response()
    };
    if let Some(origin) = origin {
        let open: [(HeaderName, HeaderValue); 6] = [
            (header::ACCESS_CONTROL_ALLOW_ORIGIN, origin),
            (header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("*")),
            (header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("Authorization, *")),
            (header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("86400")),
            (header::VARY, HeaderValue::from_static("Origin")),
            (
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                HeaderValue::from_static("WWW-Authenticate, Retry-After"),
            ),
        ];
        answer.headers_mut().extend(open);
    }
    answer
}

/// The body of a request, which has at most `most` bytes. The server refuses a larger one after its end, or
/// after `MOST_READ`: a client that still writes when the connection closes does not get the answer.
async fn read(body: Body, most: usize) -> Result<Bytes, OAuthError> {
    let mut parts = body.into_data_stream();
    let (mut kept, mut size) = (Vec::new(), 0);
    while size <= MOST_READ
        && let Some(part) = parts.next().await
    {
        let part = part.map_err(|_| {
            OAuthError::body(StatusCode::BAD_REQUEST, "The body did not come in full")
        })?;
        size += part.len();
        if size <= most {
            kept.extend_from_slice(&part);
        }
    }
    if size > most {
        let reason = format!("The body has more than {most} bytes");
        return Err(OAuthError::body(StatusCode::PAYLOAD_TOO_LARGE, &reason));
    }
    Ok(kept.into())
}

/// Why a request of a client gets no tokens.
enum OAuthError {
    /// An error of the protocol. The client reads the code.
    Refused {
        status: StatusCode,
        code: &'static str,
        description: String,
        /// The value of `WWW-Authenticate`.
        challenge: Option<String>,
    },
    Failed(Failure),
}

impl OAuthError {
    fn new(code: &'static str, description: impl Into<String>) -> Self {
        let status = StatusCode::BAD_REQUEST;
        Self::Refused { status, code, description: description.into(), challenge: None }
    }

    /// The body of the request cannot be used.
    fn body(status: StatusCode, description: &str) -> Self {
        let (code, description) = ("invalid_request", description.to_owned());
        Self::Refused { status, code, description, challenge: None }
    }
}

impl<E: Into<Failure>> From<E> for OAuthError {
    fn from(error: E) -> Self {
        Self::Failed(error.into())
    }
}

impl IntoResponse for OAuthError {
    fn into_response(self) -> Response {
        let (status, code, description, challenge) = match self {
            Self::Refused { status, code, description, challenge } => {
                (status, code, description, challenge)
            }
            Self::Failed(failure) => return failure.into_response(),
        };
        let body = Json(json!({ "error": code, "error_description": description }));
        let mut answer = (status, NOT_KEPT, body).into_response();
        if status == StatusCode::METHOD_NOT_ALLOWED {
            answer.headers_mut().insert(header::ALLOW, HeaderValue::from_static("POST"));
        }
        if let Some(Ok(challenge)) = challenge.map(HeaderValue::try_from) {
            answer.headers_mut().insert(header::WWW_AUTHENTICATE, challenge);
        }
        answer
    }
}

/// The headers of an answer with a secret.
const NOT_KEPT: [(HeaderName, HeaderValue); 2] = [
    (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
    (header::PRAGMA, HeaderValue::from_static("no-cache")),
];
