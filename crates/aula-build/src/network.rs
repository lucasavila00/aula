//! The requests of a run (`host.fetch`), as `fetch` of Node sends them: HTTP/1.1, on a thread of their
//! own.

use std::error::Error;
use std::fmt;
use std::io::{self, ErrorKind, Read};
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use dns_lookup::{AddrInfoHints, LookupErrorKind, SockType, getaddrinfo};
use flate2::read::MultiGzDecoder;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::header::{
    ACCEPT_ENCODING, CONTENT_ENCODING, HeaderMap, HeaderName, HeaderValue, USER_AGENT,
};
use reqwest::redirect::{Attempt, Policy};
use reqwest::{Method, Proxy, StatusCode, Url};
use rustls::crypto::aws_lc_rs;
use rustls::pki_types::CertificateDer;
use rustls::pki_types::pem::PemObject;
use rustls::{ClientConfig, RootCertStore};

use crate::host::{Failure, code_of, read};
use crate::proxy::Proxies;
use crate::{Files, MayFetch};

/// The most redirects of a request, and the most time to connect and between two parts of an answer: those
/// of Node.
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
    /// The names are in lower case.
    pub headers: Vec<(String, String)>,
    /// With no content encoding.
    pub body: Vec<u8>,
}

/// Sends requests to the URLs that the caller permits.
#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    may_fetch: MayFetch,
    proxies: Arc<Proxies>,
}

impl Client {
    /// Trusts the certificates of Mozilla and `extra`.
    pub fn new(
        may_fetch: MayFetch,
        extra: RootCertStore,
        proxies: Proxies,
    ) -> Result<Self, Failure> {
        let proxies = Arc::new(proxies);
        let chosen = Arc::clone(&proxies);
        let mut roots = extra;
        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let tls = ClientConfig::builder_with_provider(Arc::new(aws_lc_rs::default_provider()))
            .with_safe_default_protocol_versions()
            .map_err(|error| error.to_string())?
            .with_root_certificates(roots)
            .with_no_client_auth();
        let permitted = Arc::clone(&may_fetch);
        let http = reqwest::Client::builder()
            .tls_backend_preconfigured(tls)
            .dns_resolver(System)
            .proxy(Proxy::custom(move |url| chosen.of(url).cloned()))
            .referer(false)
            .connect_timeout(CONNECT)
            .read_timeout(SILENCE)
            .redirect(Policy::custom(move |attempt: Attempt<'_>| {
                if attempt.previous().len() > REDIRECTS {
                    attempt.error("redirect count exceeded")
                } else if let Err(refused) = permit(&permitted, attempt.url()) {
                    attempt.error(refused)
                } else {
                    attempt.follow()
                }
            }))
            .build()
            .map_err(|error| error.to_string())?;
        Ok(Self { http, may_fetch, proxies })
    }

    /// Sends `request`: the answer after redirects. The error is the cause of `fetch failed`.
    pub async fn fetch(&self, request: Request) -> Result<Response, Failure> {
        let Request { url, method, headers, body } = request;
        let url = Url::parse(&url).map_err(|error| format!("{error}: {url}"))?;
        permit(&self.may_fetch, &url)?;
        let method = Method::from_bytes(method.as_bytes()).map_err(|error| error.to_string())?;
        let mut sent = HeaderMap::new();
        sent.insert(USER_AGENT, HeaderValue::from_static("aula"));
        sent.insert(ACCEPT_ENCODING, HeaderValue::from_static("gzip"));
        for (name, value) in headers {
            let named = HeaderName::try_from(&name).map_err(|error| format!("{error}: {name}"))?;
            let value = HeaderValue::try_from(value).map_err(|error| format!("{error}: {name}"))?;
            sent.insert(named, value);
        }
        let mut request = self.http.request(method, url.clone()).headers(sent);
        if let Some(body) = body {
            request = request.body(body);
        }
        let response = request.send().await.map_err(|error| self.failure(&error, &url))?;
        let status = response.status();
        let from = response.url();
        if status == StatusCode::PROXY_AUTHENTICATION_REQUIRED
            && from.scheme() == "http"
            && self.proxies.of(from).is_some()
        {
            return Err("Proxy Authentication Required (407)".to_owned().into());
        }
        let headers = response.headers().clone();
        let body = response.bytes().await.map_err(|error| self.failure(&error, &url))?;
        let body = decoded(&headers, body.into())?;
        let headers = headers.keys().map(|name| (name.to_string(), value(&headers, name)));
        Ok(Response { status: status.as_u16(), headers: headers.collect(), body })
    }

    /// Why the request to `url` failed, with the code and the message of Node.
    fn failure(&self, error: &reqwest::Error, url: &Url) -> Failure {
        // The connection is to the proxy, if there is one.
        let url = error.url().unwrap_or(url);
        let url = self.proxies.of(url).unwrap_or(url);
        let call = if error.is_connect() {
            let host = url.host_str().unwrap_or_default().trim_matches(['[', ']']);
            let port = url.port_or_known_default().unwrap_or_default();
            ("connect", format!(" {host}:{port}"))
        } else {
            ("read", String::new())
        };
        let coded = |code: &str| Failure {
            code: Some(code.to_owned()),
            message: format!("{} {code}{}", call.0, call.1),
        };
        let mut last: &(dyn Error + 'static) = error;
        while let Some(source) = last.source() {
            last = source;
            if let Some(Unresolved(failure)) = last.downcast_ref() {
                return failure.clone();
            }
            // A server that closes the connection before the end of its answer.
            let closed = last
                .downcast_ref::<hyper::Error>()
                .is_some_and(hyper::Error::is_incomplete_message)
                || last
                    .downcast_ref::<io::Error>()
                    .is_some_and(|error| error.kind() == ErrorKind::UnexpectedEof);
            if closed {
                return coded("ECONNRESET");
            }
            if let Some(code) = last.downcast_ref::<io::Error>().and_then(code_of) {
                return coded(&format!("{code:?}"));
            }
        }
        let why = last.to_string();
        if error.is_timeout() {
            coded("ETIMEDOUT")
        } else if why.starts_with("tunnel error") {
            format!("the proxy{}: {why}", call.1).into()
        } else {
            why.into()
        }
    }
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

fn permit(may_fetch: &MayFetch, url: &Url) -> Result<(), String> {
    if may_fetch(url.as_str()) { Ok(()) } else { Err(format!("this run may not fetch {url}")) }
}

/// The values of the header `name`, as `Headers.get` gives them.
fn value(headers: &HeaderMap, name: &HeaderName) -> String {
    let values = headers.get_all(name).iter();
    let values = values.map(|value| value.as_bytes().iter().copied().map(char::from).collect());
    values.collect::<Vec<String>>().join(", ")
}

/// `body` with no content encoding: a request accepts only gzip.
fn decoded(headers: &HeaderMap, body: Vec<u8>) -> Result<Vec<u8>, String> {
    let encoding = value(headers, &CONTENT_ENCODING).to_ascii_lowercase();
    match encoding.as_str() {
        "" | "identity" => Ok(body),
        // The answer to HEAD, and of some hosts to a request that accepts gzip.
        "gzip" | "x-gzip" if body.is_empty() => Ok(body),
        "gzip" | "x-gzip" => {
            let mut plain = Vec::new();
            let read = MultiGzDecoder::new(&*body).read_to_end(&mut plain);
            read.map(|_| plain).map_err(|error| format!("the answer is no gzip: {error}"))
        }
        other => Err(format!("the answer has the content encoding {other}, and not gzip")),
    }
}

/// A host with no address.
#[derive(Debug)]
struct Unresolved(Failure);

impl fmt::Display for Unresolved {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0.message)
    }
}

impl Error for Unresolved {}

/// The addresses of `host`, in the order of the system.
pub fn addresses(host: &str) -> Result<Vec<IpAddr>, Failure> {
    let hints = AddrInfoHints { socktype: SockType::Stream.into(), ..AddrInfoHints::default() };
    let found = getaddrinfo(Some(host), None, Some(hints)).map_err(|error| {
        let code = match error.kind() {
            LookupErrorKind::Again => "EAI_AGAIN",
            LookupErrorKind::NoName | LookupErrorKind::NoData => "ENOTFOUND",
            _ => return Failure::from(format!("getaddrinfo {host}: {}", io::Error::from(error))),
        };
        Failure { code: Some(code.to_owned()), message: format!("getaddrinfo {code} {host}") }
    })?;
    Ok(found.flatten().map(|one| one.sockaddr.ip()).collect())
}

/// The resolver of the system.
struct System;

impl Resolve for System {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let found = tokio::task::spawn_blocking(move || addresses(name.as_str())).await?;
            let found = found.map_err(Unresolved)?;
            // Port 0: that of the URL.
            let found = found.into_iter().map(|address| SocketAddr::new(address, 0));
            Ok(Box::new(found) as Addrs)
        })
    }
}
