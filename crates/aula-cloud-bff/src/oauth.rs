//! The OAuth server of the MCP clients (ADR 28). Each space is an OAuth server of its own, for its own MCP server: its issuer
//! is `<app>/<space>`, and its tokens work only there. The provider of the space is only the sign-in:
//!
//! 1. A client registers (`/<space>/register`) and opens `/<space>/authorize`: the person allows it on the consent
//!    page, and signs in at the provider.
//! 2. `/callback` gives the client a code of the app, and the client takes its tokens at `/<space>/token`.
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

pub mod authorize;
mod client;
mod token;

use std::sync::Arc;

use aula_cloud_contract::{AUTHORIZE, MCP, OAUTH_RESOURCE, REGISTER, SpacePath, TOKEN};
use axum::Json;
use axum::body::{Body, Bytes};
use axum::extract::Request;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures_util::StreamExt as _;
use serde_json::json;

pub use self::authorize::{authorize, callback};
use crate::answer::{Failure, text};
use crate::levels::{Entered, Member};
use crate::mcp;
use crate::pages::WebApp;
use crate::server::Server;
use crate::session::id_of;
use crate::spaces::Space;

/// The most bytes that the server reads of the body of a request that it refuses.
const MOST_READ: usize = 8 << 20;

/// The URL of a space: the issuer of its OAuth server.
pub fn issuer(server: &Server, space: &Space) -> String {
    format!("{}/{}", server.settings.app_url.url, space.address)
}

/// What a client must know of the OAuth server of a space.
pub async fn authorization_server(
    app: WebApp,
    space: Space,
    request: Request,
    path: SpacePath,
) -> Response {
    let issuer = issuer(&app.server, &space);
    let app = app.server.settings.app_url.url.clone();
    let about = json!({
        "issuer": issuer,
        "authorization_endpoint": format!("{app}{}", AUTHORIZE.href(&path)),
        "token_endpoint": format!("{app}{}", TOKEN.href(&path)),
        "protected_resources": [format!("{app}{}", MCP.href(&path))],
        "registration_endpoint": format!("{app}{}", REGISTER.href(&path)),
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": client::AUTH_METHODS,
        "revocation_endpoint": format!("{app}{}", TOKEN.href(&path)),
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": true,
        "client_id_metadata_document_supported": false,
    });
    open(request, async |_| Json(about)).await
}

/// What a client must know of the MCP server of a space.
pub async fn protected_resource(
    app: WebApp,
    space: Space,
    request: Request,
    path: SpacePath,
) -> Response {
    let about = json!({
        "resource": format!("{}{}", app.server.settings.app_url.url, MCP.href(&path)),
        "authorization_servers": [issuer(&app.server, &space)],
        "bearer_methods_supported": ["header"],
        "resource_name": "aula-cloud",
    });
    open(request, async |_| Json(about)).await
}

/// `/<space>/register`.
pub async fn register(app: WebApp, _: Space, request: Request, _: SpacePath) -> Response {
    open(request, async |request| client::register(&app.server, posted(request)?.into_body()).await)
        .await
}

/// `/<space>/token`.
pub async fn token(app: WebApp, space: Space, request: Request, _: SpacePath) -> Response {
    open(request, async |request| {
        let (parts, body) = posted(request)?.into_parts();
        token::token(&app.server, space, &parts.headers, body).await
    })
    .await
}

/// `/<space>/mcp`: the tools, for a member of the space.
pub async fn tools(app: WebApp, space: Space, request: Request, _: SpacePath) -> Response {
    open(request, async |request| -> Result<Response, OAuthError> {
        let (parts, body) = request.into_parts();
        let member = match signed_in(&app.server, space, &parts.headers).await? {
            Ok(member) => member,
            Err(refusal) => return Ok(refusal),
        };
        let tools = mcp::service(app.server.clone(), member);
        Ok(tools.handle(Request::from_parts(parts, body)).await.into_response())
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

/// The member of the access token of a request, or the refusal. A token of another space is not valid.
async fn signed_in(
    server: &Arc<Server>,
    space: Space,
    headers: &HeaderMap,
) -> Result<Result<Box<Member>, Response>, OAuthError> {
    let path = SpacePath { space: space.address.to_string() };
    let about = format!("{}{}", server.settings.app_url.url, OAUTH_RESOURCE.href(&path));
    let challenge = format!(r#"Bearer realm="OAuth", resource_metadata="{about}""#);
    let Some(token) = bearer(headers) else {
        let challenge = [(header::WWW_AUTHENTICATE, HeaderValue::from_str(&challenge)?)];
        return Ok(Err((StatusCode::UNAUTHORIZED, NOT_KEPT, challenge).into_response()));
    };
    let id = id_of(token);
    let sign_in = sqlx::query_scalar!(
        r#"SELECT "grant" FROM oauth_tokens JOIN oauth_grants ON oauth_grants.id = "grant"
           WHERE oauth_tokens.id = $1 AND expires_at > now() AND space = $2"#,
        id,
        space.id.key(),
    )
    .fetch_optional(&server.store.database)
    .await?;
    let provider = space.provider.clone();
    let entered = match sign_in {
        Some(sign_in) => server.enter(space, sign_in).await?,
        None => Entered::Ended,
    };
    match entered {
        Entered::Member(member) => Ok(Ok(member)),
        Entered::Unavailable => {
            Ok(Err(text(StatusCode::SERVICE_UNAVAILABLE, provider.try_again())))
        }
        Entered::Ended | Entered::NotMember => Err(OAuthError::Refused {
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
    const OPEN: [(HeaderName, HeaderValue); 5] = [
        (header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*")),
        (header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("*")),
        (header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("Authorization, *")),
        (header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("86400")),
        (header::ACCESS_CONTROL_EXPOSE_HEADERS, HeaderValue::from_static("WWW-Authenticate")),
    ];
    let mut answer = if request.method() == Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else {
        answer(request).await.into_response()
    };
    answer.headers_mut().extend(OPEN);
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

/// The header that OAuth wants in an answer with a secret, beside the `Cache-Control` of each answer (RFC 6749, 5.1).
const NOT_KEPT: [(HeaderName, HeaderValue); 1] =
    [(header::PRAGMA, HeaderValue::from_static("no-cache"))];
