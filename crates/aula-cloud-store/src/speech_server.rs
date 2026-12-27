//! The list of the voices of the speech server of an install (`docs/contracts/speech-server.md`). The server has the only
//! list, so nothing here keeps it.

use std::time::Duration;

use aula_contract::ServerVoice;
use aula_diagnostic::causes;
use aula_site::catalog::server_voices;
use reqwest::{Client, StatusCode};
use url::Url;

/// The most time of the answer.
const MOST: Duration = Duration::from_secs(10);

/// The URL of `path` of the speech server at `url`.
pub fn url(server: &Url, path: &str) -> String {
    format!("{}/{path}", server.as_str().trim_end_matches('/'))
}

/// The voices of the speech server at `server`, the setting `speechServerUrl`. With no server, there are none.
///
/// # Errors
///
/// The server gives no list: the text says why.
pub async fn voices(http: &Client, server: Option<&Url>) -> Result<Vec<ServerVoice>, String> {
    let Some(server) = server else { return Ok(Vec::new()) };
    let lost = |error: reqwest::Error| {
        format!("the speech server gave no list of its voices: {}", causes(&error))
    };
    let answer = http.get(url(server, "voices")).timeout(MOST).send().await.map_err(lost)?;
    let status = answer.status();
    let body = answer.bytes().await.map_err(lost)?;
    if status != StatusCode::OK {
        let why = String::from_utf8_lossy(&body);
        return Err(format!(
            "the speech server gave no list of its voices: HTTP {}: {}",
            status.as_u16(),
            why.trim()
        ));
    }
    server_voices(&body).map_err(|why| format!("the list of the speech server is wrong: {why}"))
}
