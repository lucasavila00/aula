//! The requests of a run: HTTP/1.1, on a thread of their own.

use std::collections::BTreeMap;
use std::error::Error;
use std::iter;
use std::sync::Arc;
use std::time::Duration;

use reqwest::header::{
    ACCEPT_ENCODING, HeaderMap, HeaderName, HeaderValue, RETRY_AFTER, USER_AGENT,
};
use reqwest::redirect::{Attempt, Policy};
use reqwest::{Method, NoProxy, Proxy, Url};
use rustls::crypto::aws_lc_rs;
use rustls::pki_types::CertificateDer;
use rustls::pki_types::pem::PemObject;
use rustls::{ClientConfig, RootCertStore};

use crate::host::{Failure, read};
use crate::{Files, MayFetch};

/// The most redirects of a request, and the most time to connect and between two parts of an answer.
const REDIRECTS: usize = 20;
const CONNECT: Duration = Duration::from_secs(10);
const SILENCE: Duration = Duration::from_secs(300);

pub struct Request {
    pub url: String,
    pub method: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<Vec<u8>>,
}

pub struct Response {
    pub status: u16,
    /// The seconds of `Retry-After`.
    pub retry_after: Option<u64>,
    pub body: Vec<u8>,
}

/// Sends requests to the URLs that the caller permits.
#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    may_fetch: MayFetch,
    /// The certificates and the proxies that it is made with.
    with: Arc<(RootCertStore, Vec<Proxy>)>,
}

impl Client {
    /// Trusts the certificates of Mozilla and `extra`.
    pub fn new(
        may_fetch: MayFetch,
        extra: RootCertStore,
        proxies: Vec<Proxy>,
    ) -> Result<Self, Failure> {
        let with = Arc::new((extra.clone(), proxies.clone()));
        let mut roots = extra;
        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let tls = ClientConfig::builder_with_provider(Arc::new(aws_lc_rs::default_provider()))
            .with_safe_default_protocol_versions()
            .map_err(|error| error.to_string())?
            .with_root_certificates(roots)
            .with_no_client_auth();
        let permitted = Arc::clone(&may_fetch);
        // `no_proxy`: a request does not use the variables of the process.
        let http = reqwest::Client::builder()
            .no_proxy()
            .tls_backend_preconfigured(tls)
            .referer(false)
            .connect_timeout(CONNECT)
            .read_timeout(SILENCE)
            .redirect(Policy::custom(move |attempt: Attempt<'_>| {
                if attempt.previous().len() > REDIRECTS {
                    attempt.error("redirect count exceeded")
                } else if let Err(refused) = permitted(attempt.url().as_str()) {
                    attempt.error(refused)
                } else {
                    attempt.follow()
                }
            }));
        let http = proxies.into_iter().fold(http, reqwest::ClientBuilder::proxy);
        let http = http.build().map_err(|error| failure(&error))?;
        Ok(Self { http, may_fetch, with })
    }

    /// One with the same certificates and proxies that sends requests only to the URLs of `may_fetch`.
    pub fn only(&self, may_fetch: MayFetch) -> Result<Self, Failure> {
        let (extra, proxies) = &*self.with;
        Self::new(may_fetch, extra.clone(), proxies.clone())
    }

    /// Sends `request`: the answer after redirects. The error has the text of reqwest.
    pub async fn fetch(&self, request: Request) -> Result<Response, Failure> {
        let Request { url, method, headers, body } = request;
        let url = Url::parse(&url).map_err(|error| format!("{error}: {url}"))?;
        (self.may_fetch)(url.as_str())?;
        let method = Method::from_bytes(method.as_bytes()).map_err(|error| error.to_string())?;
        let mut sent = HeaderMap::new();
        sent.insert(USER_AGENT, HeaderValue::from_static("aula"));
        // aula's host answers a request that accepts gzip with no bytes for some files.
        sent.insert(ACCEPT_ENCODING, HeaderValue::from_static("identity"));
        for (name, value) in headers {
            let named = HeaderName::try_from(&name).map_err(|error| format!("{error}: {name}"))?;
            let value = HeaderValue::try_from(value).map_err(|error| format!("{error}: {name}"))?;
            sent.insert(named, value);
        }
        let mut request = self.http.request(method, url).headers(sent);
        if let Some(body) = body {
            request = request.body(body);
        }
        let response = request.send().await.map_err(|error| failure(&error))?;
        let status = response.status().as_u16();
        let retry_after = response.headers().get(RETRY_AFTER);
        let retry_after = retry_after.and_then(|value| value.to_str().ok()?.trim().parse().ok());
        let body = response.bytes().await.map_err(|error| failure(&error))?.into();
        Ok(Response { status, retry_after, body })
    }
}

/// The text of `error` with its causes.
fn failure(error: &reqwest::Error) -> Failure {
    let causes = iter::successors(Some(error as &dyn Error), |error| (*error).source());
    causes.map(ToString::to_string).collect::<Vec<_>>().join(": ").into()
}

/// The proxies of the environment variables `variables`.
pub fn proxies(variables: &BTreeMap<String, String>) -> Result<Vec<Proxy>, Failure> {
    // The name in lower case is first, also with an empty value.
    let value = |lower: &str, upper: &str| {
        let found = variables.get_key_value(lower).or_else(|| variables.get_key_value(upper));
        found.filter(|(_, value)| !value.is_empty())
    };
    let http = value("http_proxy", "HTTP_PROXY");
    let https = value("https_proxy", "HTTPS_PROXY").or(http);
    let direct = value("no_proxy", "NO_PROXY").and_then(|(_, hosts)| NoProxy::from_string(hosts));
    let made = |(name, url): (&String, &String), make: fn(&str) -> reqwest::Result<Proxy>| {
        // reqwest sends the requests with no proxy when it does not know the scheme.
        let known = url.split_once("://").is_none_or(|(scheme, _)| {
            ["http", "https"].iter().any(|known| scheme.eq_ignore_ascii_case(known))
        });
        let proxy = if known { make(url).ok() } else { None };
        // The value can have a password.
        let proxy =
            proxy.ok_or_else(|| format!("{name} is not the http: or https: URL of a proxy"))?;
        Ok(proxy.no_proxy(direct.clone()))
    };
    let http = http.map(|http| made(http, |url| Proxy::http(url)));
    let https = https.map(|https| made(https, |url| Proxy::https(url)));
    http.into_iter().chain(https).collect()
}

/// The certificates of the PEM file `path` (`NODE_EXTRA_CA_CERTS`): all of them, or an error.
pub fn certificates(files: &dyn Files, path: &str) -> Result<RootCertStore, String> {
    let file = read(files, path).map_err(|failure| failure.message)?;
    let mut roots = RootCertStore::empty();
    for certificate in CertificateDer::pem_slice_iter(&file) {
        let certificate = certificate.map_err(|error| error.to_string())?;
        roots.add(certificate).map_err(|error| error.to_string())?;
    }
    Ok(roots)
}
