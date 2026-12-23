//! The OIDC issuer of the install: the steps of a sign-in there, and the check of its tokens. The
//! server keeps the discovery and the keys of the issuer in memory (`Discovery`): a sign-in that a person
//! starts sends no request to the issuer.

use std::str::FromStr as _;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::causes;
use axum::http::StatusCode;
use openidconnect::core::{
    CoreGenderClaim, CoreJweContentEncryptionAlgorithm, CoreJwsSigningAlgorithm,
};
use openidconnect::{
    AdditionalClaims, ClaimsVerificationError, ClientId, DiscoveryError, HttpRequest, HttpResponse,
    IdToken, IdTokenVerifier, IssuerUrl, Nonce, PkceCodeChallenge, PkceCodeVerifier,
    ProviderMetadataWithLogout, SignatureVerificationError,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::{Mutex, OwnedMutexGuard};
use tokio::time::{Instant, sleep_until, timeout};
use url::Url;

use crate::answer::{Down, Failure};
use crate::server::Server;
use crate::settings::Settings;

/// The claim of an access token that names its client (RFC 9068).
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Client {
    client_id: Option<String>,
}

impl AdditionalClaims for Client {}

/// The access token of the issuer is a JWT, with the claims and the signature of an ID token.
type AccessToken =
    IdToken<Client, CoreGenderClaim, CoreJweContentEncryptionAlgorithm, CoreJwsSigningAlgorithm>;

/// The answer of the issuer to a sign-in.
pub struct Tokens {
    pub person: Person,
    /// The refresh token. An issuer can give none.
    pub refresh: Option<String>,
    /// The names of the fields of the answer.
    pub fields: Vec<String>,
}

/// The answer of the issuer to a refresh token.
pub struct Refreshed {
    /// The new refresh token. It takes the place of the old one also when `answer` is not a yes: an issuer can
    /// give a token that works one time, and then not give the keys that check the access token.
    pub refresh: Option<String>,
    pub answer: Answer,
}

/// What the issuer says of the person of a refresh token. The texts are the causes, for the log.
#[derive(Debug, PartialEq)]
pub enum Answer {
    /// The person can still sign in to the app.
    Yes,
    /// The issuer refuses the person.
    No(String),
    /// The issuer did not say yes or no: it is down or busy, or another server answered in its place.
    Down(String),
    /// The issuer refuses the app, or does not understand it: the settings of the install are wrong.
    Failed(String),
}

impl Answer {
    /// The answer of the token endpoint that has no access token, from its status and its body.
    fn of(status: u16, body: &Value) -> Self {
        let error = body["error"].as_str();
        let cause =
            format!("the token endpoint gave {status}, {}", error.unwrap_or("not an OAuth answer"));
        match error {
            _ if status >= 500 || status == 429 => Self::Down(cause),
            Some("temporarily_unavailable" | "server_error") => Self::Down(cause),
            Some(error) if status == 400 && NO.contains(&error) => Self::No(cause),
            Some(_) => Self::Failed(cause),
            // For example the page of a proxy.
            None => Self::Down(cause),
        }
    }
}

/// The errors of a token endpoint that refuse the person. `invalid_grant` is of RFC 6749. With the others, an
/// issuer asks the person to sign in again (OpenID Connect Core 3.1.2.6).
const NO: [&str; 4] =
    ["invalid_grant", "interaction_required", "login_required", "consent_required"];

/// The person of an access token of the issuer that is for the app.
pub struct Person {
    /// The id of the person at the issuer.
    pub subject: String,
    pub email: Option<String>,
    pub name: Option<String>,
}

/// Why a code of the issuer gives no sign-in. The text is for the person.
pub struct Refused(pub String);

/// The discovery and the keys of the issuer are read again after this time.
const KEPT: Duration = Duration::from_secs(5 * 60);
/// The time between two reads when the first one failed, or did not have the key of a token.
const AGAIN: Duration = Duration::from_secs(5);
/// The most time of a read.
const READ_TIME: Duration = Duration::from_secs(10);
/// The most time of the issuer for a refresh.
const REFRESH_TIME: Duration = Duration::from_secs(20);

/// The discovery and the keys of the issuer, in memory. One request at a time reads them, and the others wait
/// for its result.
#[derive(Default)]
pub struct Discovery(Arc<Mutex<Option<Read>>>);

/// The last read.
struct Read {
    at: Instant,
    result: Result<Arc<ProviderMetadataWithLogout>, Unread>,
}

/// Why the issuer gave no answer that the server can use.
#[derive(Clone)]
struct Unread {
    /// The issuer is down. Another error is a wrong issuer in the settings, or a defect.
    down: bool,
    causes: String,
}

impl Unread {
    fn of(error: &reqwest::Error) -> Self {
        Self { down: is_unanswered(error), causes: causes(error) }
    }

    /// The error of a request that cannot go on: a person can try again only when the issuer is down.
    fn failure(self, server: &Server) -> Failure {
        let Self { down, causes } = self;
        if down {
            Down { again: server.try_again().to_string(), causes }.into()
        } else {
            causes.into()
        }
    }
}

impl From<Unread> for Answer {
    fn from(Unread { down, causes }: Unread) -> Self {
        if down { Self::Down(causes) } else { Self::Failed(causes) }
    }
}

impl Discovery {
    /// The last read, or a new one when it is too old.
    async fn get(&self, server: &Server) -> Result<Arc<ProviderMetadataWithLogout>, Unread> {
        let last = self.0.clone().lock_owned().await;
        if let Some(read) = &*last
            && read.at.elapsed() < if read.result.is_ok() { KEPT } else { AGAIN }
        {
            return read.result.clone();
        }
        Self::read(last, server).await
    }

    /// A read after `old`, which does not have the key of a token of the issuer.
    async fn after(
        &self,
        old: &Arc<ProviderMetadataWithLogout>,
        server: &Server,
    ) -> Result<Arc<ProviderMetadataWithLogout>, Unread> {
        let is_old = |read: &Read| read.result.as_ref().is_ok_and(|read| Arc::ptr_eq(read, old));
        let at = self.0.lock().await.as_ref().filter(|read| is_old(read)).map(|read| read.at);
        if let Some(at) = at {
            // The others do not wait for this: the lock is free.
            sleep_until(at + AGAIN).await;
            let last = self.0.clone().lock_owned().await;
            if last.as_ref().is_some_and(is_old) {
                return Self::read(last, server).await;
            }
        }
        self.get(server).await
    }

    async fn read(
        mut last: OwnedMutexGuard<Option<Read>>,
        server: &Server,
    ) -> Result<Arc<ProviderMetadataWithLogout>, Unread> {
        let (http, issuer) = (server.http.clone(), server.settings.issuer.clone());
        // A browser that goes away does not stop the read: the next one has its result.
        let read = tokio::spawn(async move {
            let result = timeout(READ_TIME, discovered(http, issuer)).await;
            let late = || Unread { down: true, causes: "no answer in time".to_owned() };
            let result = result.unwrap_or_else(|_| Err(late()));
            *last = Some(Read { at: Instant::now(), result: result.clone() });
            result
        });
        read.await.unwrap_or_else(|error| Err(Unread { down: false, causes: causes(&error) }))
    }

    /// Makes the last read older.
    #[cfg(test)]
    pub async fn pass(&self, time: Duration) {
        if let Some(read) = &mut *self.0.lock().await {
            read.at -= time;
        }
    }
}

async fn discovered(
    http: reqwest::Client,
    issuer: String,
) -> Result<Arc<ProviderMetadataWithLogout>, Unread> {
    let unread = |error| Unread { down: is_down(&error), causes: causes(&error) };
    let url = IssuerUrl::new(issuer).map_err(|error| unread(DiscoveryError::UrlParse(error)))?;
    let send = |request| send(http.clone(), request);
    ProviderMetadataWithLogout::discover_async(url, &send).await.map(Arc::new).map_err(unread)
}

/// A sign-in at the issuer.
pub struct Issuer<'a> {
    server: &'a Server,
    settings: &'a Settings,
    metadata: Arc<ProviderMetadataWithLogout>,
}

/// The issuer signed a token with a key that it did not have at the last read.
struct UnknownKey;

impl<'a> Issuer<'a> {
    /// The issuer of `server`, from its discovery and its keys.
    pub async fn discover(server: &'a Server) -> Result<Self, Failure> {
        Self::read(server).await.map_err(|unread| unread.failure(server))
    }

    async fn read(server: &'a Server) -> Result<Self, Unread> {
        let metadata = server.discovery.get(server).await?;
        Ok(Self { server, settings: &server.settings, metadata })
    }

    /// Where the browser signs in. It comes back to `/callback` with `state` and a code, which
    /// only the holder of `verifier` can use.
    pub fn sign_in(&self, state: &str, verifier: &str) -> Url {
        let verifier = PkceCodeVerifier::new(verifier.to_owned());
        let challenge = PkceCodeChallenge::from_code_verifier_sha256(&verifier);
        let mut url = self.metadata.authorization_endpoint().url().clone();
        url.query_pairs_mut()
            .append_pair("response_type", "code")
            .append_pair("client_id", &self.settings.client_id)
            .append_pair("redirect_uri", &self.redirect())
            // offline_access: some issuers give a refresh token only for this scope.
            .append_pair("scope", "openid offline_access")
            .append_pair("state", state)
            .append_pair("code_challenge", challenge.as_str())
            .append_pair("code_challenge_method", "S256");
        url
    }

    /// Where the browser signs out, when the issuer has such a page. It comes back to the app.
    pub fn sign_out(&self) -> Option<Url> {
        let end = self.metadata.additional_metadata().end_session_endpoint.as_ref()?;
        let mut url = end.url().clone();
        url.query_pairs_mut()
            .append_pair("client_id", &self.settings.client_id)
            .append_pair("post_logout_redirect_uri", &format!("{}/", self.settings.app.url));
        Some(url)
    }

    /// The tokens of the code of a sign-in.
    pub async fn tokens(
        &self,
        code: &str,
        verifier: &str,
    ) -> Result<Result<Tokens, Refused>, Failure> {
        let settings = self.settings;
        let (status, tokens) = self
            .ask(&[
                ("grant_type", "authorization_code"),
                ("code", code),
                ("redirect_uri", &self.redirect()),
                ("code_verifier", verifier),
            ])
            .await?
            .map_err(|error| Unread::of(&error).failure(self.server))?;
        let Some(access) = tokens["access_token"].as_str().filter(|_| status == 200) else {
            if let Answer::Down(causes) = Answer::of(status, &tokens) {
                return Err(Unread { down: true, causes }.failure(self.server));
            }
            let reason = format!("the issuer gave no token for the code ({status})");
            return Ok(Err(Refused(reason)));
        };
        let person = self.person(access).await.map_err(|unread| unread.failure(self.server))?;
        let person = person.ok_or_else(|| {
            Refused(format!(
                "the token of {} is not for {}: give the client {} this audience",
                settings.issuer, settings.app.url, settings.client_id
            ))
        });
        Ok(person.map(|person| Tokens {
            person,
            refresh: tokens["refresh_token"].as_str().map(str::to_owned),
            fields: tokens.as_object().into_iter().flat_map(|all| all.keys().cloned()).collect(),
        }))
    }

    /// Asks whether the person of a refresh token can still sign in to the app.
    pub async fn refresh(server: &Server, refresh: &str) -> Refreshed {
        let no_token = |answer| Refreshed { refresh: None, answer };
        let fields = [("grant_type", "refresh_token"), ("refresh_token", refresh)];
        let asked = timeout(REFRESH_TIME, async {
            let issuer = Issuer::read(server).await?;
            match issuer.ask(&fields).await {
                Ok(Ok((status, body))) => Ok((issuer, status, body)),
                Ok(Err(error)) => Err(Unread::of(&error).into()),
                Err(failure) => Err(Answer::Failed(failure.to_string())),
            }
        });
        let late = |_| Err(Answer::Down("no answer in time".to_owned()));
        let (issuer, status, body) = match asked.await.unwrap_or_else(late) {
            Ok(answer) => answer,
            Err(answer) => return no_token(answer),
        };
        let Some(access) = body["access_token"].as_str().filter(|_| status == 200) else {
            return no_token(Answer::of(status, &body));
        };
        let answer = match issuer.person(access).await {
            Ok(Some(_)) => Answer::Yes,
            Ok(None) => Answer::No("its new access token is not valid for the app".to_owned()),
            Err(error) => error.into(),
        };
        Refreshed { refresh: body["refresh_token"].as_str().map(str::to_owned), answer }
    }

    /// The status and the body of the answer of the token endpoint: `null` when it is not JSON. The inner error
    /// is of the request.
    async fn ask(
        &self,
        fields: &[(&str, &str)],
    ) -> Result<Result<(u16, Value), reqwest::Error>, Failure> {
        let endpoint = self.metadata.token_endpoint().ok_or("the issuer has no token_endpoint")?;
        let (id, secret) = (&self.settings.client_id, &self.settings.client_secret);
        let client = [("client_id", id.as_str()), ("client_secret", secret.as_str())];
        let form = [fields, &client].concat();
        let answer = match self.server.http.post(endpoint.url().clone()).form(&form).send().await {
            Ok(answer) => answer,
            Err(error) => return Ok(Err(error)),
        };
        let status = answer.status().as_u16();
        let body = answer.bytes().await;
        Ok(body.map(|body| (status, serde_json::from_slice(&body).unwrap_or_default())))
    }

    /// The person of `access`. When the issuer signed it with a new key, this reads the keys again.
    async fn person(&self, access: &str) -> Result<Option<Person>, Unread> {
        if let Ok(person) = self.check(&self.metadata, access) {
            return Ok(person);
        }
        let metadata = self.server.discovery.after(&self.metadata, self.server).await?;
        Ok(self.check(&metadata, access).unwrap_or(None))
    }

    /// The person of `access`, or `None` when it is not a valid token of the issuer for the app:
    /// its audience is the app or the client of the app, or its `client_id` is that client.
    /// Some issuers set the audience to the redirect URI, and the client in `client_id`.
    fn check(
        &self,
        metadata: &ProviderMetadataWithLogout,
        access: &str,
    ) -> Result<Option<Person>, UnknownKey> {
        let Ok(token) = AccessToken::from_str(access) else { return Ok(None) };
        let verifier = IdTokenVerifier::new_public_client(
            ClientId::new(self.settings.client_id.clone()),
            metadata.issuer().clone(),
            metadata.jwks().clone(),
        )
        .allow_any_alg()
        .allow_all_jose_types()
        // The lines below check the audience.
        .require_audience_match(false);
        // An access token has no nonce.
        let claims = match token.claims(&verifier, |_: Option<&Nonce>| Ok(())) {
            Ok(claims) => claims,
            // A new key can have the id of an old one.
            Err(ClaimsVerificationError::SignatureVerification(
                SignatureVerificationError::NoMatchingKey
                | SignatureVerificationError::CryptoError(_),
            )) => return Err(UnknownKey),
            Err(_) => return Ok(None),
        };
        let client = &self.settings.client_id;
        let ours = claims.additional_claims().client_id.as_ref() == Some(client)
            || claims
                .audiences()
                .iter()
                .any(|audience| **audience == *client || **audience == self.settings.app.url);
        Ok(ours.then(|| Person {
            subject: claims.subject().to_string(),
            email: claims.email().map(|email| email.to_string()).filter(|email| !email.is_empty()),
            name: claims
                .name()
                .and_then(|name| name.get(None))
                .map(|name| name.to_string())
                .filter(|name| !name.is_empty())
                .or_else(|| claims.preferred_username().map(|name| name.to_string()))
                .filter(|name| !name.is_empty()),
        }))
    }

    fn redirect(&self) -> String {
        format!("{}/callback", self.settings.app.url)
    }
}

/// Whether the discovery failed because the issuer is down: it gave a 5xx or a 429, or no answer. Another error
/// is a wrong issuer in the settings, or a defect.
fn is_down(error: &DiscoveryError<reqwest::Error>) -> bool {
    match error {
        DiscoveryError::Request(error) => is_unanswered(error),
        DiscoveryError::Response(status, ..) => {
            status.is_server_error() || *status == StatusCode::TOO_MANY_REQUESTS
        }
        _ => false,
    }
}

/// Whether the network gave no full answer to a request. The other error is a request that cannot be sent.
fn is_unanswered(error: &reqwest::Error) -> bool {
    !error.is_builder()
}

/// The network of `openidconnect`.
async fn send(http: reqwest::Client, request: HttpRequest) -> Result<HttpResponse, reqwest::Error> {
    let answer = http.execute(request.try_into()?).await?;
    let status = answer.status();
    let headers = answer.headers().clone();
    let mut response = HttpResponse::new(answer.bytes().await?.to_vec());
    *response.status_mut() = status;
    *response.headers_mut() = headers;
    Ok(response)
}
