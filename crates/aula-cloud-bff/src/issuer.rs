//! The OIDC issuer of a provider: the steps of a sign-in there, with the client of `openidconnect`. Who
//! signs in is in the ID token. The server keeps the discovery and the keys of each issuer in memory (`Discoveries`): a
//! sign-in that a person starts sends no request to the issuer.

use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use aula_cloud_contract::CALLBACK;
use aula_diagnostic::causes;
use axum::http::StatusCode;
use openidconnect::core::{
    CoreAuthenticationFlow, CoreClient, CoreErrorResponseType, CoreIdToken, CoreTokenResponse,
};
use openidconnect::{
    AuthType, AuthorizationCode, ClaimsVerificationError, ClientId, ClientSecret, CsrfToken,
    DiscoveryError, EndpointMaybeSet, EndpointNotSet, EndpointSet, HttpRequest, HttpResponse,
    IssuerUrl, Nonce, NonceVerifier, OAuth2TokenResponse as _, PkceCodeChallenge, PkceCodeVerifier,
    ProviderMetadataWithLogout, RedirectUrl, RefreshToken, RequestTokenError, Scope,
    SignatureVerificationError, StandardErrorResponse, TokenResponse as _,
};
use serde::{Deserialize, Serialize};
use tokio::sync::{Mutex, OwnedMutexGuard};
use tokio::time::{Instant, sleep_until, timeout};
use url::Url;

use crate::answer::{Down, Failure};
use crate::sign_in::{Authentication, Provider};

/// The app, as the client of the issuer.
type Client = CoreClient<
    EndpointSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointMaybeSet,
    EndpointMaybeSet,
>;

/// Why the token endpoint gave no tokens.
type NoTokens = RequestTokenError<reqwest::Error, StandardErrorResponse<CoreErrorResponseType>>;

/// What the server must know again when a person comes back from the issuer. The cookie of the sign-in has it,
/// sealed for the `state`.
#[derive(Deserialize, Serialize)]
pub struct Pending {
    /// The PKCE verifier: only its holder can use the code.
    verifier: PkceCodeVerifier,
    /// The ID token of the sign-in has it.
    nonce: Nonce,
}

/// The start of a sign-in.
pub struct SignInUrl {
    /// Where the browser signs in. It comes back to `/callback` with `state` and a code.
    pub url: Url,
    pub state: String,
    pub pending: Pending,
}

/// The answer of the issuer to a sign-in.
pub struct Tokens {
    pub person: Person,
    /// The refresh token. An issuer can give none.
    pub refresh: Option<String>,
}

/// The answer of the issuer to a refresh token.
pub struct Refreshed {
    /// The new refresh token. It takes the place of the old one also when `answer` is not a yes: an issuer can
    /// give a token that works one time, and then not give the keys that check the ID token.
    pub refresh: Option<String>,
    pub answer: Answer,
}

/// What the issuer says of the person of a refresh token. The texts are the causes, for the log.
#[derive(Debug, PartialEq)]
pub enum Answer {
    /// The issuer gave new tokens. The email is that of the new ID token, when there is one.
    Yes(Option<String>),
    /// The issuer refuses the person.
    No(String),
    /// The issuer did not say yes or no: it is down or busy, or another server answered in its place.
    Down(String),
    /// The issuer refuses the app, or does not understand it: the settings of the install are wrong.
    Failed(String),
}

impl Answer {
    /// The answer of the token endpoint that has no tokens. `status` is its HTTP status.
    fn of(status: Option<u16>, error: NoTokens) -> Self {
        let (code, cause) = match error {
            RequestTokenError::Request(error) => return Unread::of(&error).into(),
            RequestTokenError::ServerResponse(answer) => {
                let code = answer.error().as_ref().to_owned();
                (Some(code.clone()), code)
            }
            // For example the page of a proxy.
            error => (None, causes(&error)),
        };
        let status = status.unwrap_or_default();
        let cause = format!("the token endpoint gave {status}, {cause}");
        match code.as_deref() {
            _ if status >= 500 || status == 429 => Self::Down(cause),
            Some("temporarily_unavailable" | "server_error") | None => Self::Down(cause),
            Some(error) if status == 400 && NO.contains(&error) => Self::No(cause),
            Some(_) => Self::Failed(cause),
        }
    }
}

/// The errors of a token endpoint that refuse the person. `invalid_grant` is of RFC 6749. With the others, an
/// issuer asks the person to sign in again (OpenID Connect Core 3.1.2.6).
const NO: [&str; 4] =
    ["invalid_grant", "interaction_required", "login_required", "consent_required"];

/// The person of an ID token of the issuer.
pub struct Person {
    /// The id of the person at the issuer.
    pub subject: String,
    /// In lower case.
    pub email: Option<String>,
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

/// The discovery and the keys of each issuer, by its URL.
#[derive(Default)]
pub struct Discoveries(Mutex<HashMap<String, Arc<Discovery>>>);

impl Discoveries {
    /// That of the issuer of `provider`.
    async fn of(&self, provider: &Provider) -> Arc<Discovery> {
        self.0.lock().await.entry(provider.issuer.clone()).or_default().clone()
    }

    /// Makes the last read of each issuer older.
    #[cfg(test)]
    pub async fn pass(&self, time: Duration) {
        for discovery in self.0.lock().await.values() {
            if let Some(read) = &mut *discovery.0.lock().await {
                read.at -= time;
            }
        }
    }
}

/// The discovery and the keys of an issuer, in memory. One request at a time reads them, and the others wait
/// for its result.
#[derive(Default)]
struct Discovery(Arc<Mutex<Option<Read>>>);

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
    fn failure(self, provider: &Provider) -> Failure {
        let Self { down, causes } = self;
        if down { Down { again: provider.try_again(), causes }.into() } else { causes.into() }
    }
}

impl From<Unread> for Answer {
    fn from(Unread { down, causes }: Unread) -> Self {
        if down { Self::Down(causes) } else { Self::Failed(causes) }
    }
}

impl Discovery {
    /// The last read, or a new one when it is too old.
    async fn get(
        &self,
        http: &reqwest::Client,
        issuer: &str,
    ) -> Result<Arc<ProviderMetadataWithLogout>, Unread> {
        let last = self.0.clone().lock_owned().await;
        if let Some(read) = &*last
            && read.at.elapsed() < if read.result.is_ok() { KEPT } else { AGAIN }
        {
            return read.result.clone();
        }
        Self::read(last, http, issuer).await
    }

    /// A read after `old`, which does not have the key of a token of the issuer.
    async fn after(
        &self,
        old: &Arc<ProviderMetadataWithLogout>,
        http: &reqwest::Client,
        issuer: &str,
    ) -> Result<Arc<ProviderMetadataWithLogout>, Unread> {
        let is_old = |read: &Read| read.result.as_ref().is_ok_and(|read| Arc::ptr_eq(read, old));
        let at = self.0.lock().await.as_ref().filter(|read| is_old(read)).map(|read| read.at);
        if let Some(at) = at {
            // The others do not wait for this: the lock is free.
            sleep_until(at + AGAIN).await;
            let last = self.0.clone().lock_owned().await;
            if last.as_ref().is_some_and(is_old) {
                return Self::read(last, http, issuer).await;
            }
        }
        self.get(http, issuer).await
    }

    async fn read(
        mut last: OwnedMutexGuard<Option<Read>>,
        http: &reqwest::Client,
        issuer: &str,
    ) -> Result<Arc<ProviderMetadataWithLogout>, Unread> {
        let (http, issuer) = (http.clone(), issuer.to_owned());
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
    authentication: &'a Authentication,
    provider: &'a Provider,
    metadata: Arc<ProviderMetadataWithLogout>,
    client: Client,
}

impl<'a> Issuer<'a> {
    /// The issuer of `provider`, from its discovery and its keys.
    pub async fn discover(
        authentication: &'a Authentication,
        provider: &'a Provider,
    ) -> Result<Self, Failure> {
        Self::read(authentication, provider).await.map_err(|unread| unread.failure(provider))
    }

    async fn read(
        authentication: &'a Authentication,
        provider: &'a Provider,
    ) -> Result<Self, Unread> {
        let discovery = authentication.discoveries.of(provider).await;
        let metadata = discovery.get(&authentication.http, &provider.issuer).await?;
        Self::of(authentication, provider, metadata)
    }

    fn of(
        authentication: &'a Authentication,
        provider: &'a Provider,
        metadata: Arc<ProviderMetadataWithLogout>,
    ) -> Result<Self, Unread> {
        let redirect = RedirectUrl::new(format!("{}{}", authentication.app, CALLBACK.href(&())))
            .map_err(|error| Unread { down: false, causes: causes(&error) })?;
        let client = CoreClient::from_provider_metadata(
            (*metadata).clone(),
            ClientId::new(provider.client.clone()),
            Some(ClientSecret::new(provider.secret.clone())),
        )
        .set_auth_type(AuthType::RequestBody)
        .set_redirect_uri(redirect);
        Ok(Self { authentication, provider, metadata, client })
    }

    /// A new sign-in, with its own `state`, nonce and PKCE verifier.
    pub fn sign_in(&self) -> SignInUrl {
        let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
        let (url, state, nonce) = self
            .client
            .authorize_url(
                CoreAuthenticationFlow::AuthorizationCode,
                || CsrfToken::new_random_len(32),
                || Nonce::new_random_len(32),
            )
            // The library adds the scope openid.
            .add_scope(Scope::new("email".to_owned()))
            // Some issuers give a refresh token only for this scope.
            .add_scope(Scope::new("offline_access".to_owned()))
            .set_pkce_challenge(challenge)
            .url();
        SignInUrl { url, state: state.into_secret(), pending: Pending { verifier, nonce } }
    }

    /// Where the browser signs out, when the issuer has such a page. It comes back to the app.
    pub fn sign_out(&self) -> Option<Url> {
        let end = self.metadata.additional_metadata().end_session_endpoint.as_ref()?;
        let mut url = end.url().clone();
        url.query_pairs_mut()
            .append_pair("client_id", &self.provider.client)
            .append_pair("post_logout_redirect_uri", &format!("{}/", self.authentication.app));
        Some(url)
    }

    /// The tokens of the code of a sign-in.
    pub async fn tokens(
        &self,
        code: String,
        Pending { verifier, nonce }: Pending,
    ) -> Result<Result<Tokens, Refused>, Failure> {
        let status = Arc::<OnceLock<u16>>::default();
        let send = |request| send_noted(self.authentication.http.clone(), request, status.clone());
        let code = self.client.exchange_code(AuthorizationCode::new(code))?;
        let tokens = match code.set_pkce_verifier(verifier).request_async(&send).await {
            Ok(tokens) => tokens,
            Err(error) => {
                return match Answer::of(status.get().copied(), error) {
                    Answer::Down(causes) => {
                        Err(Unread { down: true, causes }.failure(self.provider))
                    }
                    Answer::No(cause) | Answer::Failed(cause) => {
                        Ok(Err(Refused(format!("the issuer gave no token for the code: {cause}"))))
                    }
                    Answer::Yes(_) => Err("a refusal of the issuer is no yes".into()),
                };
            }
        };
        let issuer = &self.provider.issuer;
        let Some(token) = tokens.id_token() else {
            return Ok(Err(Refused(format!("{issuer} gave no ID token"))));
        };
        let person =
            self.person(token, &nonce).await.map_err(|unread| unread.failure(self.provider));
        Ok(match person? {
            Ok(person) => Ok(Tokens {
                person,
                refresh: tokens.refresh_token().map(|token| token.secret().clone()),
            }),
            Err(error) => {
                Err(Refused(format!("the ID token of {issuer} is not valid: {}", causes(&error))))
            }
        })
    }

    /// Asks whether the person `subject` of a refresh token can still sign in to the app.
    pub async fn refresh(
        authentication: &'a Authentication,
        provider: &'a Provider,
        subject: &str,
        refresh: &str,
    ) -> Refreshed {
        let renewed = Self::renewed(authentication, provider, refresh.to_owned());
        let asked = timeout(REFRESH_TIME, renewed).await;
        let late = |_| Err(Answer::Down("no answer in time".to_owned()));
        let (issuer, tokens) = match asked.unwrap_or_else(late) {
            Ok(tokens) => tokens,
            Err(answer) => return Refreshed { refresh: None, answer },
        };
        let answer = match tokens.id_token() {
            // An issuer can give none for a refresh.
            None => Answer::Yes(None),
            // The nonce was of the sign-in: a new ID token needs none.
            Some(token) => match issuer.person(token, |_: Option<&Nonce>| Ok(())).await {
                Ok(Ok(person)) if person.subject == subject => Answer::Yes(person.email),
                Ok(Ok(_)) => Answer::Failed("its new ID token is of another person".to_owned()),
                Ok(Err(error)) => {
                    Answer::Failed(format!("its new ID token is not valid: {}", causes(&error)))
                }
                Err(unread) => unread.into(),
            },
        };
        Refreshed { refresh: tokens.refresh_token().map(|token| token.secret().clone()), answer }
    }

    /// The new tokens of a refresh token.
    async fn renewed(
        authentication: &'a Authentication,
        provider: &'a Provider,
        refresh: String,
    ) -> Result<(Self, CoreTokenResponse), Answer> {
        let issuer = Self::read(authentication, provider).await?;
        let refresh = RefreshToken::new(refresh);
        let status = Arc::<OnceLock<u16>>::default();
        let send = |request| send_noted(authentication.http.clone(), request, status.clone());
        let request = issuer.client.exchange_refresh_token(&refresh);
        let request = request.map_err(|error| Answer::Failed(causes(&error)))?;
        let answer = request.request_async(&send).await;
        let tokens = answer.map_err(|error| Answer::of(status.get().copied(), error))?;
        Ok((issuer, tokens))
    }

    /// The person of an ID token. When the issuer signed it with a new key, this reads the keys again.
    async fn person(
        &self,
        token: &CoreIdToken,
        nonce: impl NonceVerifier + Copy,
    ) -> Result<Result<Person, ClaimsVerificationError>, Unread> {
        match self.check(token, nonce) {
            // A new key can have the id of an old one.
            Err(ClaimsVerificationError::SignatureVerification(
                SignatureVerificationError::NoMatchingKey
                | SignatureVerificationError::CryptoError(_),
            )) => {
                let Self { authentication, provider, metadata, .. } = self;
                let discovery = authentication.discoveries.of(provider).await;
                let metadata =
                    discovery.after(metadata, &authentication.http, &provider.issuer).await?;
                Ok(Self::of(authentication, provider, metadata)?.check(token, nonce))
            }
            person => Ok(person),
        }
    }

    fn check(
        &self,
        token: &CoreIdToken,
        nonce: impl NonceVerifier,
    ) -> Result<Person, ClaimsVerificationError> {
        let claims = token.claims(&self.client.id_token_verifier(), nonce)?;
        Ok(Person {
            subject: claims.subject().to_string(),
            email: claims
                .email()
                .map(|email| email.to_lowercase())
                .filter(|email| !email.is_empty()),
        })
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

/// `send`, which also writes the status of the answer to `status`: the errors of `openidconnect` do not have it.
async fn send_noted(
    http: reqwest::Client,
    request: HttpRequest,
    status: Arc<OnceLock<u16>>,
) -> Result<HttpResponse, reqwest::Error> {
    let answer = send(http, request).await?;
    status.get_or_init(|| answer.status().as_u16());
    Ok(answer)
}
