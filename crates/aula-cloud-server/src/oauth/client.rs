//! The registration of the MCP clients (RFC 7591), and the check of their redirect URIs.
//!
//! The id of a client is its registration, sealed: the server keeps nothing. A registration has no end,
//! because a client cannot see that its id ended before it sends a person to `/authorize`.

use std::sync::Arc;

use axum::Json;
use axum::body::Body;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse as _, Response};
use serde::{Deserialize, Serialize};
use serde_json::json;
use url::{Host, Url};

use super::{NOT_KEPT, OAuthError, read};
use crate::sealed::{self, Use};
use crate::server::Server;
use crate::session::{id_of, now, random};

/// How a client can prove who it is at `/token`, the preferred one first.
pub const AUTH_METHODS: [&str; 3] = ["client_secret_basic", "client_secret_post", "none"];

/// The most bytes of the body of a registration.
pub const MOST_BYTES: usize = 16 * 1024;
/// The most bytes of what the id of a client has: each URL of a sign-in has the id, and a proxy can refuse a
/// long one.
const MOST_SEALED: usize = 2048;

/// A registered client.
///
/// A client keeps its sealed registration with no end. From aula v1, add only a field that can be absent.
#[derive(Deserialize, Serialize)]
pub struct Client {
    /// The SHA-256 of the id: the client in the database and in a sign-in.
    #[serde(skip)]
    pub key: String,
    pub name: Option<String>,
    pub redirect_uris: Vec<String>,
    /// `None` when the registration named none.
    pub auth_method: Option<String>,
    /// The SHA-256 of the secret. `None` for a public client.
    pub secret: Option<String>,
}

/// What a client says of itself.
#[derive(Deserialize)]
struct Registration {
    #[serde(flatten)]
    display: Display,
    redirect_uris: Option<Vec<String>>,
    grant_types: Option<Vec<String>>,
    response_types: Option<Vec<String>>,
    token_endpoint_auth_method: Option<String>,
    token_endpoint_auth_methods_supported: Option<Vec<String>>,
}

/// What the answer gives back as it came.
#[derive(Deserialize, Serialize)]
struct Display {
    #[serde(skip_serializing_if = "Option::is_none")]
    client_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    client_uri: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    logo_uri: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    policy_uri: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tos_uri: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    jwks_uri: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    contacts: Option<Vec<String>>,
}

/// `/register`: gives the client its id and its secret.
pub async fn register(
    State(server): State<Arc<Server>>,
    body: Body,
) -> Result<Response, OAuthError> {
    let body = read(body, MOST_BYTES).await?;
    let json: serde_json::Value = serde_json::from_slice(&body)
        .map_err(|_| OAuthError::new("invalid_request", "Invalid JSON payload"))?;
    let asked: Registration =
        serde_json::from_value(json).map_err(|error| invalid(error.to_string()))?;
    let display = &asked.display;
    for (name, uri) in [
        ("client_uri", &display.client_uri),
        ("logo_uri", &display.logo_uri),
        ("policy_uri", &display.policy_uri),
        ("tos_uri", &display.tos_uri),
        ("jwks_uri", &display.jwks_uri),
    ] {
        let web = |uri: &String| {
            Url::parse(uri).is_ok_and(|url| matches!(url.scheme(), "http" | "https"))
        };
        if !uri.as_ref().is_none_or(web) {
            return Err(invalid(format!(
                "Invalid {name}: must be an absolute http: or https: URL"
            )));
        }
    }
    let grant_types = grant_types(&asked)?;
    let auth_method = auth_method(&asked)?;
    let redirect_uris = redirect_uris(asked.redirect_uris)?;

    let secret = if auth_method == "none" { None } else { Some(random()?) };
    let named = asked.token_endpoint_auth_method.is_some()
        || asked.token_endpoint_auth_methods_supported.is_some();
    let client = Client {
        key: String::new(),
        name: asked.display.client_name.clone(),
        redirect_uris,
        auth_method: named.then(|| auth_method.to_owned()),
        secret: secret.as_deref().map(id_of),
    };
    if serde_json::to_vec(&client)?.len() > MOST_SEALED {
        return Err(invalid("client_name and redirect_uris are too long"));
    }
    let id = sealed::seal_value(&server.settings.client_secret, Use::Client, "", &client)?;

    let mut answer = serde_json::to_value(&asked.display)?;
    answer["client_id"] = json!(id);
    answer["redirect_uris"] = json!(client.redirect_uris);
    answer["grant_types"] = json!(grant_types);
    answer["response_types"] = json!(["code"]);
    answer["token_endpoint_auth_method"] = json!(auth_method);
    answer["client_id_issued_at"] = json!(now()?);
    if let Some(secret) = secret {
        answer["client_secret"] = json!(secret);
        answer["client_secret_issued_at"] = answer["client_id_issued_at"].clone();
        // It has no end.
        answer["client_secret_expires_at"] = json!(0);
    }
    Ok((StatusCode::CREATED, NOT_KEPT, Json(answer)).into_response())
}

fn invalid(description: impl Into<String>) -> OAuthError {
    OAuthError::new("invalid_client_metadata", description)
}

/// The grant types that the client gets: those that it asks for and that this server has. Each client
/// signs a person in, so it has the code flow.
fn grant_types(asked: &Registration) -> Result<Vec<&'static str>, OAuthError> {
    let has = |list: &Option<Vec<String>>, value: &str| {
        list.as_ref().is_none_or(|list| list.iter().any(|one| one == value))
    };
    if let Some(other) = asked.response_types.iter().flatten().find(|one| *one != "code") {
        return Err(invalid(format!("Unsupported response_type: {other}")));
    }
    if !has(&asked.grant_types, "authorization_code") || !has(&asked.response_types, "code") {
        return Err(invalid(
            "grant_types authorization_code and response_types code must be registered together",
        ));
    }
    let refresh = asked.grant_types.is_some() && has(&asked.grant_types, "refresh_token");
    Ok(if refresh {
        vec!["authorization_code", "refresh_token"]
    } else {
        vec!["authorization_code"]
    })
}

/// How the client proves who it is: its preferred way, else the first of its ways that this server has.
fn auth_method(asked: &Registration) -> Result<&'static str, OAuthError> {
    let preferred = asked.token_endpoint_auth_method.as_deref();
    let supported = asked.token_endpoint_auth_methods_supported.as_deref();
    if let (Some(preferred), Some(supported)) = (preferred, supported)
        && !supported.iter().any(|one| one == preferred)
    {
        return Err(invalid(
            "token_endpoint_auth_method must be included in token_endpoint_auth_methods_supported",
        ));
    }
    let offered = |method: &str| match supported {
        Some(supported) => supported.iter().any(|one| one == method),
        None => preferred.unwrap_or("client_secret_basic") == method,
    };
    AUTH_METHODS
        .into_iter()
        .find(|method| preferred == Some(method))
        .or_else(|| AUTH_METHODS.into_iter().find(|method| offered(method)))
        .ok_or_else(|| {
            invalid(format!(
                "Client does not support an accepted token endpoint authentication method. Supported methods: {}",
                AUTH_METHODS.join(", ")
            ))
        })
}

/// The redirect URIs, when each is one that a client can have and one can get a code.
fn redirect_uris(asked: Option<Vec<String>>) -> Result<Vec<String>, OAuthError> {
    let uris = asked.filter(|uris| !uris.is_empty());
    let uris = uris.ok_or_else(|| invalid("redirect_uris is required and must not be empty"))?;
    let urls: Option<Vec<Url>> = uris.iter().map(|uri| parsed(uri)).collect();
    let urls = urls.ok_or_else(|| invalid("Invalid redirect URI"))?;
    if !urls.iter().any(gets_a_code) {
        return Err(invalid("Redirect URI must use https, or http on a loopback host"));
    }
    Ok(uris)
}

fn parsed(uri: &str) -> Option<Url> {
    const CODE: [&str; 6] = ["javascript", "data", "vbscript", "file", "mailto", "blob"];
    let uri = uri.trim();
    let url = Url::parse(uri).ok()?;
    let safe = !uri.contains(|c: char| c == '#' || c.is_control())
        && url.username().is_empty()
        && url.password().is_none()
        && !CODE.contains(&url.scheme());
    safe.then_some(url)
}

/// Whether this server sends a code there: only through TLS, or to the computer of the person.
fn gets_a_code(url: &Url) -> bool {
    url.scheme() == "https" || (url.scheme() == "http" && is_loopback(url))
}

/// Whether the host of `url` is the computer of the person.
pub fn is_loopback(url: &Url) -> bool {
    match url.host() {
        Some(Host::Domain(host)) => host == "localhost",
        Some(Host::Ipv4(host)) => host.is_loopback(),
        Some(Host::Ipv6(host)) => host.is_loopback(),
        None => false,
    }
}

impl Client {
    /// The URL of `uri`, when it is a redirect URI of this client. An app on the computer of the
    /// person listens on any port (RFC 8252).
    pub fn redirect(&self, uri: &str) -> Option<Url> {
        let url = parsed(uri).filter(gets_a_code)?;
        let any_port = |registered: &String| {
            let Ok(mut registered) = Url::parse(registered) else { return false };
            is_loopback(&registered) && registered.set_port(url.port()).is_ok() && registered == url
        };
        let known = self.redirect_uris.iter().any(|one| one == uri || any_port(one));
        known.then_some(url)
    }
}

impl Server {
    /// The client with this id, or `None` when this server did not make the id.
    pub fn client(&self, id: &str) -> Option<Client> {
        let client = sealed::open_value(&self.settings.client_secret, Use::Client, "", id)?;
        Some(Client { key: id_of(id), ..client })
    }
}
