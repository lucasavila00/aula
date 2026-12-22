//! The OIDC issuer of the install: the steps of a sign-in there, and the check of its tokens. The
//! server reads the discovery and the keys of the issuer again for each sign-in.

use std::str::FromStr as _;

use openidconnect::core::{
    CoreGenderClaim, CoreJweContentEncryptionAlgorithm, CoreJwsSigningAlgorithm,
};
use openidconnect::{
    AdditionalClaims, ClientId, HttpRequest, HttpResponse, IdToken, IdTokenVerifier, IssuerUrl,
    Nonce, PkceCodeChallenge, PkceCodeVerifier, ProviderMetadataWithLogout,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

use crate::answer::Failure;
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
pub enum Refreshed {
    /// The person can still sign in. An issuer can give a new refresh token.
    Signed {
        refresh: Option<String>,
    },
    Refused,
    /// The issuer has an error, with this status: it did not say no.
    Unavailable(u16),
}

/// The person of an access token of the issuer that is for the app.
pub struct Person {
    /// The id of the person at the issuer.
    pub subject: String,
    pub email: Option<String>,
    pub name: Option<String>,
    /// The end of the token, in seconds since 1970-01-01 UTC.
    pub expires_at: i64,
}

/// Why a code of the issuer gives no session. The text is for the person.
pub struct Refused(pub String);

/// A sign-in at the issuer.
pub struct Issuer<'a> {
    settings: &'a Settings,
    http: &'a reqwest::Client,
    metadata: ProviderMetadataWithLogout,
}

impl<'a> Issuer<'a> {
    /// Reads the discovery and the keys of the issuer of `settings`.
    pub async fn discover(
        settings: &'a Settings,
        http: &'a reqwest::Client,
    ) -> Result<Self, Failure> {
        let url = IssuerUrl::new(settings.issuer.clone())?;
        let send = |request| send(http.clone(), request);
        let metadata = ProviderMetadataWithLogout::discover_async(url, &send).await?;
        Ok(Self { settings, http, metadata })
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
            // offline_access: Cloudflare Access gives a refresh token only for this scope.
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
            .await?;
        let Some(access) = tokens["access_token"].as_str() else {
            let reason = format!("the issuer gave no token for the code ({status})");
            return Ok(Err(Refused(reason)));
        };
        let person = self.check(access).ok_or_else(|| {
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
    pub async fn refresh(&self, refresh: &str) -> Result<Refreshed, Failure> {
        let fields = [("grant_type", "refresh_token"), ("refresh_token", refresh)];
        let (status, tokens) = self.ask(&fields).await?;
        if status >= 500 {
            return Ok(Refreshed::Unavailable(status));
        }
        let person = tokens["access_token"].as_str().and_then(|access| self.check(access));
        Ok(person.map_or(Refreshed::Refused, |_| Refreshed::Signed {
            refresh: tokens["refresh_token"].as_str().map(str::to_owned),
        }))
    }

    /// The status and the tokens of the token endpoint: `null` when the status is not 200.
    async fn ask(&self, fields: &[(&str, &str)]) -> Result<(u16, Value), Failure> {
        let endpoint = self.metadata.token_endpoint().ok_or("the issuer has no token_endpoint")?;
        let (id, secret) = (&self.settings.client_id, &self.settings.client_secret);
        let client = [("client_id", id.as_str()), ("client_secret", secret.as_str())];
        let form = [fields, &client].concat();
        let answer = self.http.post(endpoint.url().clone()).form(&form).send().await?;
        let status = answer.status().as_u16();
        Ok((status, if status == 200 { answer.json().await? } else { Value::Null }))
    }

    /// The person of `access`, or `None` when it is not a valid token of the issuer for the app:
    /// its audience is the app or the client of the app, or its `client_id` is that client.
    /// Cloudflare Access sets the audience to the redirect URI, and the client in `client_id`.
    fn check(&self, access: &str) -> Option<Person> {
        let token = AccessToken::from_str(access).ok()?;
        let verifier = IdTokenVerifier::new_public_client(
            ClientId::new(self.settings.client_id.clone()),
            self.metadata.issuer().clone(),
            self.metadata.jwks().clone(),
        )
        .allow_any_alg()
        .allow_all_jose_types()
        // The lines below check the audience.
        .require_audience_match(false);
        // An access token has no nonce.
        let claims = token.claims(&verifier, |_: Option<&Nonce>| Ok(())).ok()?;
        let client = &self.settings.client_id;
        let ours = claims.additional_claims().client_id.as_ref() == Some(client)
            || claims
                .audiences()
                .iter()
                .any(|audience| **audience == *client || **audience == self.settings.app.url);
        ours.then(|| Person {
            subject: claims.subject().to_string(),
            email: claims.email().map(|email| email.to_string()).filter(|email| !email.is_empty()),
            name: claims
                .name()
                .and_then(|name| name.get(None))
                .map(|name| name.to_string())
                .filter(|name| !name.is_empty())
                .or_else(|| claims.preferred_username().map(|name| name.to_string()))
                .filter(|name| !name.is_empty()),
            expires_at: claims.expiration().timestamp(),
        })
    }

    fn redirect(&self) -> String {
        format!("{}/callback", self.settings.app.url)
    }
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
