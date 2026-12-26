//! The proxy of a request: the variables of a run, with the rules of `fetch` in Node (`EnvHttpProxyAgent`
//! of undici).

use std::collections::BTreeMap;

use reqwest::Url;

/// The proxies of the requests to `http:` and to `https:`, and the hosts that need none.
#[derive(Default)]
pub struct Proxies {
    http: Option<Url>,
    https: Option<Url>,
    direct: Vec<Direct>,
}

/// An entry of `NO_PROXY`.
struct Direct {
    /// With no dot at its start and its end. `*` is each host.
    host: String,
    port: Option<u16>,
    /// `*.name` is the hosts below `name`, and not `name`.
    below: bool,
}

impl Proxies {
    /// The proxies of `variables`: none without `NODE_USE_ENV_PROXY=1`.
    pub fn new(variables: &BTreeMap<String, String>) -> Result<Self, String> {
        if variables.get("NODE_USE_ENV_PROXY").is_none_or(|value| value != "1") {
            return Ok(Self::default());
        }
        // The name in lower case is first, also with an empty value.
        let value = |lower: &str, upper: &str| {
            let value = variables.get(lower).or_else(|| variables.get(upper));
            value.map(String::as_str).filter(|value| !value.is_empty())
        };
        let http = value("http_proxy", "HTTP_PROXY").map(proxy).transpose()?;
        let https = value("https_proxy", "HTTPS_PROXY").map(proxy).transpose()?;
        let direct = value("no_proxy", "NO_PROXY").unwrap_or_default();
        let direct = direct.split(|c: char| c == ',' || c.is_whitespace());
        let direct = direct.filter(|entry| !entry.is_empty()).map(Direct::new).collect();
        Ok(Self { https: https.or_else(|| http.clone()), http, direct })
    }

    /// The proxy of a request to `url`.
    pub fn of(&self, url: &Url) -> Option<&Url> {
        let host = url.host_str()?.trim_matches(['[', ']']);
        let host = host.strip_suffix('.').unwrap_or(host);
        let port = url.port_or_known_default();
        if self.direct.iter().any(|entry| entry.has(host, port)) {
            return None;
        }
        if url.scheme() == "https" { self.https.as_ref() } else { self.http.as_ref() }
    }
}

/// The URL of a proxy. An error does not have the value: it can have a password.
fn proxy(value: &str) -> Result<Url, String> {
    let url = Url::parse(value).map_err(|error| format!("Invalid proxy URL: {error}"))?;
    match url.scheme() {
        "http" | "https" => Ok(url),
        other => Err(format!("Invalid proxy URL: {other}: is not http: or https:")),
    }
}

impl Direct {
    fn new(entry: &str) -> Self {
        // An IPv6 address has a port only after its brackets.
        let (host, port) = match entry.rsplit_once(':') {
            Some((host, port)) if host.ends_with(']') || !host.contains(':') => {
                port.parse().map_or((entry, None), |port| (host, Some(port)))
            }
            _ => (entry, None),
        };
        let host = host.trim_matches(['[', ']']);
        let host = host.strip_prefix('*').filter(|rest| rest.starts_with('.')).unwrap_or(host);
        let host = host.strip_prefix('.').unwrap_or(host);
        let host = host.strip_suffix('.').unwrap_or(host).to_lowercase();
        Self { host, port, below: entry.starts_with('*') }
    }

    fn has(&self, host: &str, port: Option<u16>) -> bool {
        // As in Node, port 0 is each port.
        if self.port.is_some_and(|own| own != 0 && Some(own) != port) {
            return false;
        }
        let below = host.strip_suffix(&self.host).is_some_and(|start| start.ends_with('.'));
        self.host == "*" || below || (!self.below && host == self.host)
    }
}
