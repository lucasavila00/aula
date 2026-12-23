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

use axum::body::{Body, Bytes};
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::StreamExt as _;
use serde_json::{Value, json};

#[cfg(test)]
pub use self::authorize::tests as sign_ins;
pub use self::authorize::{authorize, callback};
use crate::answer::{Failure, text};
use crate::limits::limited;
use crate::mcp;
use crate::server::Server;
use crate::session::{id_of, now};
use crate::sign_in::Renewed;

/// The most bytes of a request of a client.
pub const MOST_BYTES: usize = 1024 * 1024;
/// The most bytes that the server reads of the body of a request that it refuses.
const MOST_READ: usize = 8 * MOST_BYTES;

/// The routes of the clients: the OAuth server, and the MCP server behind it.
pub fn router(server: &Arc<Server>) -> Router {
    let tools = Router::new()
        .route_service("/mcp", mcp::service(server.clone()))
        .route_layer(middleware::from_fn_with_state(server.clone(), limited))
        .route_layer(middleware::from_fn_with_state(server.clone(), signed_in));
    // A client in a browser reads these from its own origin.
    let open = Router::new()
        .route("/.well-known/oauth-authorization-server", get(authorization_server))
        .route("/.well-known/oauth-protected-resource/mcp", get(protected_resource))
        .route("/register", post(client::register).fallback(only_post))
        .route("/token", post(token::token).fallback(only_post))
        .merge(tools)
        .layer(middleware::from_fn(cors));
    open.with_state(server.clone())
}

async fn authorization_server(State(server): State<Arc<Server>>) -> Json<Value> {
    let app = &server.settings.app.url;
    Json(json!({
        "issuer": app,
        "authorization_endpoint": format!("{app}/authorize"),
        "token_endpoint": format!("{app}/token"),
        "protected_resources": [format!("{app}/mcp")],
        "registration_endpoint": format!("{app}/register"),
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": client::AUTH_METHODS,
        "revocation_endpoint": format!("{app}/token"),
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": true,
        "client_id_metadata_document_supported": false,
    }))
}

async fn protected_resource(State(server): State<Arc<Server>>) -> Json<Value> {
    let app = &server.settings.app.url;
    Json(json!({
        "resource": format!("{app}/mcp"),
        "authorization_servers": [app],
        "bearer_methods_supported": ["header"],
        "resource_name": "aula-cloud",
    }))
}

/// The answer of `/register` and `/token` to another method than POST.
async fn only_post() -> OAuthError {
    OAuthError::Refused {
        status: StatusCode::METHOD_NOT_ALLOWED,
        code: "invalid_request",
        description: "Method not allowed: use POST".to_owned(),
        challenge: None,
    }
}

/// Lets in only a request with an access token of a sign-in, and gives its `Person` to the tools.
async fn signed_in(
    State(server): State<Arc<Server>>,
    mut request: Request,
    next: Next,
) -> Result<Response, OAuthError> {
    let app = &server.settings.app.url;
    let challenge = format!(
        r#"Bearer realm="OAuth", resource_metadata="{app}/.well-known/oauth-protected-resource/mcp""#
    );
    let Some(token) = bearer(request.headers()) else {
        let challenge = [(header::WWW_AUTHENTICATE, HeaderValue::from_str(&challenge)?)];
        return Ok((StatusCode::UNAUTHORIZED, NOT_KEPT, challenge).into_response());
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
    let person = match renewed {
        Renewed::Signed(person) => person,
        Renewed::Unavailable => {
            return Ok(text(StatusCode::SERVICE_UNAVAILABLE, server.try_again()));
        }
        Renewed::Ended => {
            return Err(OAuthError::Refused {
                status: StatusCode::UNAUTHORIZED,
                code: "invalid_token",
                description: "Invalid access token".to_owned(),
                challenge: Some(format!(r#"{challenge}, error="invalid_token""#)),
            });
        }
    };
    request.extensions_mut().insert(person);
    Ok(next.run(request).await)
}

/// The token of `Authorization: Bearer <token>`.
fn bearer(headers: &HeaderMap) -> Option<&str> {
    let (scheme, token) = headers.get(header::AUTHORIZATION)?.to_str().ok()?.split_once(' ')?;
    let token = token.trim_start();
    let one = !token.is_empty() && !token.contains([' ', ',', '\t']);
    (scheme.eq_ignore_ascii_case("bearer") && one).then_some(token)
}

/// Lets a page of any origin read the answers. A token is not a cookie: the page must have it.
async fn cors(request: Request, next: Next) -> Response {
    let origin = request.headers().get(header::ORIGIN).cloned();
    let mut answer = if request.method() == Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else {
        next.run(request).await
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
